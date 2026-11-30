import { useEffect, useRef, useState } from "react";
import { call } from "../api";
import { invokeStrict, isTauri } from "../lib/tauri-bridge";

type Phase = "idle" | "starting" | "wait" | "ok" | "err";

/**
 * Microsoft sign-in, two ways, both ending in Xbox Live -> XSTS -> Minecraft profile in Rust:
 *  1. Browser: open the Microsoft page, sign in, paste the address of the blank page you land on (`ms_auth_begin` / `ms_auth_complete`).
 *  2. Device code: type a short code at microsoft.com/link (`start_microsoft_device_login`, progress on the `ms-login` event).
 * Both need an Azure application (client) id: embedded by the build, or pasted here once and kept in settings.
 */
export default function MicrosoftSignIn({ onDone }: { onDone: (name: string) => void }) {
  const [phase, setPhase] = useState<Phase>("idle"), [err, setErr] = useState(""), [pasted, setPasted] = useState(""), [appId, setAppId] = useState("");
  const [code, setCode] = useState(""), [uri, setUri] = useState(""), [opened, setOpened] = useState(false);
  const unlisten = useRef<null | (() => void)>(null);
  useEffect(() => () => { unlisten.current?.(); }, []);

  const saveId = async () => { if (appId.trim()) await invokeStrict("set_setting", { key: "ms_client_id", value: appId.trim() }, 8000); };
  const openBrowser = async () => {
    setPhase("starting"); setErr("");
    try {
      await saveId();
      const r = await invokeStrict<{ url: string }>("ms_auth_begin", {}, 8000);
      await invokeStrict("open_external", { url: r.url }, 8000);
      setOpened(true); setPhase("idle");
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); setPhase("err"); }
  };
  const finish = async () => {
    setPhase("starting"); setErr("");
    try {
      const r = await invokeStrict<{ username: string }>("ms_auth_complete", { pasted }, 60000);
      setPhase("ok"); onDone(r.username);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); setPhase("err"); }
  };
  const deviceCode = async () => {
    setPhase("starting"); setErr("");
    try {
      await saveId();
      const { listen } = await import("@tauri-apps/api/event");
      unlisten.current?.();
      unlisten.current = await listen<{ ok: boolean; username?: string; error?: string }>("ms-login", (e) => {
        if (e.payload.ok) { setPhase("ok"); onDone(e.payload.username ?? "Player"); } else { setErr(e.payload.error ?? "Sign-in failed."); setPhase("err"); }
      });
      const r: any = await invokeStrict("start_microsoft_device_login", {}, 20000);
      setCode(r.user_code); setUri(r.verification_uri || "https://www.microsoft.com/link"); setPhase("wait");
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); setPhase("err"); }
  };
  const busy = phase === "starting";

  if (phase === "ok") return <div role="status" className="rounded-[12px] p-5 text-[13.5px] font-semibold" style={{ background: "var(--surface)", color: "var(--ok)" }}>Signed in.</div>;
  return (
    <div className="rounded-[12px] p-5 space-y-4" style={{ background: "var(--surface)" }} data-testid="ms-signin">
      <p className="m-0 text-[13px] leading-relaxed mute">Sign in with Microsoft to play on online-mode servers with your real skin. You approve it on microsoft.com; Luminos never sees your password. No Minecraft account? Use the Play offline tab: it works right away.</p>
      <input className="field !pl-3.5 num" placeholder="Application (client) ID, only needed once" aria-label="Microsoft application ID" value={appId} onChange={(e) => setAppId(e.target.value)} />
      <div className="flex items-center gap-3 flex-wrap">
        <button className="btn-primary" disabled={busy} onClick={() => void openBrowser()}>{busy && !opened ? "Opening…" : opened ? "Open sign-in page again" : "1. Open Microsoft sign-in"}</button>
        <button className="btn-quiet" disabled={busy} onClick={() => void deviceCode()}>Use a device code instead</button>
      </div>
      {opened && (
        <div className="space-y-2">
          <div className="text-[12px] mute">2. After signing in you land on a blank page. Copy its full address from the browser's address bar and paste it here.</div>
          <input className="field !pl-3.5 num" placeholder="https://login.live.com/oauth20_desktop.srf?code=…" aria-label="Redirected address" value={pasted} onChange={(e) => setPasted(e.target.value)} onKeyDown={(e) => e.key === "Enter" && pasted.trim() && void finish()} />
          <button className="btn-primary" disabled={busy || !pasted.trim()} onClick={() => void finish()}>{busy ? "Signing in…" : "Finish sign-in"}</button>
        </div>
      )}
      {phase === "wait" && (
        <div className="space-y-2">
          <div className="text-[12px] mute">Open {uri.replace(/^https?:\/\//, "")} and enter this code:</div>
          <div className="flex items-center gap-3"><code className="num text-[26px] font-bold select-text" style={{ letterSpacing: "0.18em" }}>{code}</code><button className="btn-quiet" onClick={() => void call("open_external", { url: uri })}>Open page</button></div>
          <div className="text-[12px] mute" role="status">Waiting for you to approve…</div>
        </div>
      )}
      {err && <div role="alert" className="text-[12.5px] leading-snug" style={{ color: "var(--bad)" }}>{err}</div>}
      {!isTauri() && <div className="text-[11.5px] mute">Microsoft sign-in runs in the desktop app.</div>}
    </div>
  );
}
