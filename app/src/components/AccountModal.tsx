import { useState, useSyncExternalStore } from "react";
import { Modal } from "./ui";
import { Icon } from "./Icon";
import { Pills } from "./ui";
import { authlibArg, ELY_API, validYggdrasil } from "../authlib";
import { call } from "../api";
import { invokeStrict, isTauri } from "../lib/tauri-bridge";
import MicrosoftSignIn from "./MicrosoftSignIn";

type Kind = "OFFLINE" | "ELY.BY" | "MICROSOFT";
export type Acct = { id: string; kind: Kind; name: string; server?: string };
type AState = { list: Acct[]; active: string };
const KEY = "luminos.accounts.v1";
let state: AState | null = null;
const subs = new Set<() => void>();
function read(seed?: string): AState {
  if (state) return state;
  try { state = JSON.parse(localStorage.getItem(KEY) || "null"); } catch { /* first run */ }
  if (!state) { const n = seed || "Player"; state = { list: [{ id: "off-" + n, kind: "OFFLINE", name: n }], active: "off-" + n }; }
  return state;
}
function write(n: AState) { state = n; try { localStorage.setItem(KEY, JSON.stringify(n)); } catch { /* private mode */ } subs.forEach((f) => f()); }
export function addAccount(acc: Acct) { const a = read(); write({ list: [...a.list.filter((x) => x.id !== acc.id), acc], active: acc.id }); void call("create_account", { name: acc.name, kind: acc.kind }).catch(() => undefined); }
export function useAccounts(seed?: string) {
  read(seed);
  useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => state);
  const s = state!;
  return { ...s, current: s.list.find((a) => a.id === s.active) || s.list[0] };
}

type Tab = "list" | "offline" | "ely" | "authlib" | "ms";
export default function AccountModal({ onClose }: { onClose: () => void }) {
  const a = useAccounts();
  const [tab, setTab] = useState<Tab>(() => { const t = sessionStorage.getItem("luminos.accounts.tab") as Tab | null; sessionStorage.removeItem("luminos.accounts.tab"); return t ?? "offline"; }), [name, setName] = useState(""), [server, setServer] = useState("");
  const [pw, setPw] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const valid = tab === "ely" ? name.trim().length >= 2 && pw.length > 0 : /^[A-Za-z0-9_]{3,16}$/.test(name.trim());
  const submit = async () => {
    setBusy(true); setErr("");
    try {
      if (tab === "offline") {
        if (isTauri()) await invokeStrict("login_offline", { username: name.trim() }, 15000);
        add({ id: "off-" + name.trim(), kind: "OFFLINE", name: name.trim() });
      } else if (tab === "ely") {
        const r = await invokeStrict<{ username: string }>("login_elyby", { username: name.trim(), password: pw }, 30000);
        const acc: Acct = { id: "ely-" + r.username, kind: "ELY.BY", name: r.username, server: ELY_API };
        write({ list: [...a.list.filter((x) => x.id !== acc.id), acc], active: acc.id }); setTab("list"); setName(""); setPw("");
      } else add({ id: "ely-" + name.trim(), kind: "ELY.BY", name: name.trim(), server: server.trim() || undefined });
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  const srvErr = server ? validYggdrasil(server) : null;
  const add = (acc: Acct) => { write({ list: [...a.list.filter((x) => x.id !== acc.id), acc], active: acc.id }); void call("create_account", { name: acc.name, kind: acc.kind }); setTab("list"); setName(""); };
  return (
    <Modal title="Accounts" onClose={onClose} w={540}>
      <div className="mb-5"><Pills value={tab} onChange={setTab} items={[{ id: "offline", label: "Play offline" }, { id: "ms", label: "Microsoft" }, { id: "ely", label: "Ely.by" }, { id: "list", label: "Accounts" }, { id: "authlib", label: "Custom server" }]} /></div>
      {tab === "list" && (
        <div className="space-y-2">
          {a.list.map((x) => (
            <button key={x.id} onClick={() => write({ ...a, active: x.id })} className="w-full h-[56px] px-4 rounded-[10px] flex items-center gap-3 text-left t" style={{ background: a.active === x.id ? "var(--accent)" : "var(--surface)", color: a.active === x.id ? "var(--accent-fg)" : "var(--fg)" }}>
              <Icon n="profile" s={18} />
              <span className="flex-1 min-w-0"><span className="block text-[13.5px] font-semibold">{x.name}</span><span className="block text-[11.5px] truncate opacity-70">{x.kind === "OFFLINE" ? "Offline account" : x.kind === "ELY.BY" ? `Ely.by · ${x.server || ELY_API}` : "Microsoft"}</span></span>
              {a.active === x.id && <Icon n="check" s={16} />}
            </button>
          ))}
        </div>
      )}
      {(tab === "offline" || tab === "ely" || tab === "authlib") && (
        <div className="space-y-4">
          <p className="m-0 text-[13px] leading-relaxed mute">
            {tab === "offline" ? "An offline account has a name and no sign-in. It works in single player, LAN and offline-mode servers. It cannot join online-mode servers." : tab === "ely" ? "Sign in with your Ely.by username or email and password. They are sent over HTTPS to authserver.ely.by only, and your Ely.by skin shows on servers that use it." : "Point the game at any Yggdrasil-compatible auth server. Luminos adds the authlib-injector agent for you."}
          </p>
          <input className="field !pl-3.5" placeholder={tab === "offline" ? "Player name (3–16 letters, numbers, _)" : "Username or email"} onKeyDown={(e) => e.key === "Enter" && valid && !srvErr && !busy && void submit()} aria-label="Player name" value={name} onChange={(e) => setName(e.target.value)} />
          {tab === "ely" && <input type="password" className="field !pl-3.5" placeholder="Password" aria-label="Password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} onKeyDown={(e) => e.key === "Enter" && valid && !busy && void submit()} />}
          {tab === "authlib" && <input className="field !pl-3.5 num" placeholder={ELY_API} aria-label="Auth server URL" value={server} onChange={(e) => setServer(e.target.value)} />}
          {srvErr && <div className="text-[12px]" style={{ color: "var(--bad)" }}>{srvErr}</div>}
          {tab === "authlib" && <code className="block text-[11px] break-all rounded-[8px] p-3 select-text" style={{ background: "var(--surface)" }}>{authlibArg(server.trim() || ELY_API)}</code>}
          {err && <div role="alert" className="text-[12.5px] leading-snug" style={{ color: "var(--bad)" }}>{err}</div>}
          <div className="flex justify-end"><button className="btn-primary" data-testid="account-submit" disabled={!valid || !!srvErr || busy} style={{ opacity: valid && !srvErr && !busy ? 1 : 0.45 }} onClick={() => void submit()}>{busy ? "Working…" : tab === "offline" ? "Play offline" : tab === "ely" ? "Sign in with Ely.by" : "Add account"}</button></div>
        </div>
      )}
      {tab === "ms" && <MicrosoftSignIn onDone={(n) => { addAccount({ id: "ms-" + n, kind: "MICROSOFT", name: n }); setTab("list"); }} />}
    </Modal>
  );
}
