import { APP_VERSION, type useAppUpdate } from "./UpdateBanner";
import { safeInvoke } from "../lib/tauri-bridge";

const mb = (n: number) => (n / 1048576).toFixed(1);

/** The updater as plain editorial rows: version line, one primary action, live progress. Used by Settings and by the updater dialog. */
export default function UpdatePanel({ u }: { u: ReturnType<typeof useAppUpdate> }) {
  const i = u.info, p = u.progress, busy = !!p, avail = !!i?.updateAvailable;
  const total = p?.total || i?.assetSize || i?.sizeBytes || 0;
  const current = i?.currentVersion ?? APP_VERSION;
  const status = u.checking ? "Checking for updates…" : avail ? `Version ${i!.latestVersion} is ready to install.` : i ? "You are on the latest version." : "Check whether a newer version is available.";
  return (
    <div data-testid="updater" data-state={busy ? (p!.phase) : avail ? "available" : "current"}>
      <div className="erow">
        <div className="min-w-0">
          <div className="text-[15px] font-medium num">Luminos v{current}{!avail && i && <span className="mute font-normal"> · Up to date</span>}</div>
          <div className="text-[13px] mute mt-0.5">{status}{i?.latestVersion && !avail && i.latestVersion !== current ? ` Latest: v${i.latestVersion}.` : ""}</div>
        </div>
        <div className="flex items-center gap-2">
          {!busy && <button className="btn-quiet" disabled={u.checking} onClick={() => void u.check()} data-testid="check-updates">{u.checking ? "Checking…" : "Check for updates"}</button>}
          {!busy && (avail
            ? <button className="btn-primary" onClick={() => void u.install()} data-testid="install-update">Update to v{i!.latestVersion} and restart</button>
            : <button className="btn-quiet" disabled={!i?.downloadUrl} onClick={() => void u.install()} data-testid="reinstall-update">Reinstall latest build</button>)}
        </div>
      </div>
      {busy && (
        <div className="py-5" style={{ borderTop: "1px solid var(--line)" }} aria-live="polite">
          <div className="flex items-baseline justify-between text-[13px]">
            <span className="font-medium">{p!.phase === "installing" ? "Installing. Luminos will restart in a moment." : "Downloading the installer"}</span>
            <span className="num">{p!.percent}%</span>
          </div>
          <div className="mt-3 h-[6px] rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,.08)" }} role="progressbar" aria-valuenow={p!.percent} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full" style={{ width: `${p!.percent}%`, background: "var(--accent)", transition: "width 120ms linear" }} />
          </div>
          <div className="mt-2 text-[12.5px] mute num">{mb(p!.done)} MB of {total ? mb(total) : "?"} MB{p!.bytesPerSec ? ` · ${mb(p!.bytesPerSec)} MB/s` : ""}</div>
        </div>
      )}
      {u.error && <div role="alert" className="py-3 text-[13px]" style={{ color: "#FCA5A5", borderTop: "1px solid var(--line)" }}>{u.error}</div>}
      <div className="erow">
        <div className="text-[13px] mute max-w-[520px]">The installer is downloaded to your temp folder and checked before it runs. Luminos closes, installs, and opens again.</div>
        {i?.page && !busy && <button onClick={() => void safeInvoke("open_external", { url: i.page }, null)} className="link-quiet underline">Release notes</button>}
      </div>
    </div>
  );
}
