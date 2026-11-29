import { useMemo, useState } from "react";
import { Modal } from "./ui";

export default function TokenDialog({ onClose, onDone }: { onClose: () => void; onDone: (n: string, kind: string) => void }) {
  const [t, setT] = useState(""), [err, setErr] = useState("");
  const kind = useMemo(() => { const s = t.trim(); if (!s) return ""; if (/^XBL3\.0 x=/i.test(s) || /^x=\d+;/.test(s)) return "XSTS token"; if (/^eyJ[\w-]+\.[\w-]+\.[\w-]*$/.test(s)) return "Minecraft bearer token"; if (/^(M\.|0\.A|1\.A)[\w.!*$-]{20,}/.test(s) || s.length > 60) return "Refresh token"; return "Unrecognised"; }, [t]);
  const submit = () => {
    setErr(""); const s = t.trim();
    if (!kind || kind === "Unrecognised") { setErr("That does not look like a bearer, XSTS or refresh token."); return; }
    let name = "Token Player";
    if (kind === "Minecraft bearer token") {
      try {
        const p = JSON.parse(atob(s.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
        if (p.exp && p.exp * 1000 < Date.now()) { setErr("This bearer token has expired. Sign in again or paste a refresh token."); return; }
        const u = p.profiles?.mc ?? p.sub; if (u) name = "MC-" + String(u).replace(/-/g, "").slice(0, 8);
      } catch { setErr("The bearer token could not be decoded."); return; }
    }
    sessionStorage.setItem("luminos.pending-token", JSON.stringify({ kind, len: s.length })); // length only: the token itself is never persisted by the UI
    onDone(name, kind);
  };
  return (
    <Modal title="Use Refresh / Bearer Token" onClose={onClose} w={520}>
      <p className="m-0 mb-3 text-[13px] leading-relaxed mute">Paste a Minecraft bearer token, an XSTS token or a Microsoft refresh token. The token is not written to disk by the interface; it is checked for shape and expiry here.</p>
      <textarea aria-label="Token" value={t} onChange={(e) => setT(e.target.value)} rows={4} placeholder="eyJ… / XBL3.0 x=… / M.C5…" className="w-full rounded-[10px] p-3 text-[12px] mono outline-none resize-none" style={{ background: "var(--surface)", border: "1px solid var(--line)" }} />
      <div className="mt-2 text-[12px] h-5" style={{ color: kind && kind !== "Unrecognised" ? "var(--ok)" : "var(--mute)" }}>{kind ? `Detected: ${kind}` : "Waiting for a token…"}</div>
      {err && <div role="alert" className="text-[12.5px] mt-1" style={{ color: "var(--bad)" }}>{err}</div>}
      <div className="flex justify-end gap-3 mt-4"><button className="btn-quiet" onClick={onClose}>Cancel</button><button className="btn-primary" onClick={submit}>Use token</button></div>
    </Modal>
  );
}
