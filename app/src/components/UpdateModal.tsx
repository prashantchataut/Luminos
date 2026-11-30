import { useEffect } from "react";
import type { useAppUpdate } from "./UpdateBanner";
import UpdatePanel from "./UpdatePanel";

/** Updater dialog (opened from the update banner): the same panel as Settings, in a calm 560px sheet. */
export default function UpdateModal({ u, onClose }: { u: ReturnType<typeof useAppUpdate>; onClose: () => void }) {
  useEffect(() => { void u.check(); }, []);
  useEffect(() => { const f = (e: KeyboardEvent) => { if (e.key === "Escape" && !u.progress) onClose(); }; addEventListener("keydown", f); return () => removeEventListener("keydown", f); }, [u.progress]);
  return (
    <div className="fixed inset-0 z-[70] grid place-items-center scrim" role="dialog" aria-modal="true" aria-label="Luminos updates" onMouseDown={(e) => e.target === e.currentTarget && !u.progress && onClose()}>
      <div className="w-[600px] max-w-[92vw] rounded-[16px] px-8 py-7 pop" style={{ background: "#111318", boxShadow: "0 0 0 1px var(--line), 0 30px 80px rgba(0,0,0,.6)" }}>
        <div className="flex items-center justify-between mb-2">
          <h2 className="title-sm">Updates</h2>
          {!u.progress && <button onClick={onClose} aria-label="Close" className="h-8 w-8 rounded-[8px] t hover:bg-white/5 mute">×</button>}
        </div>
        <UpdatePanel u={u} />
      </div>
    </div>
  );
}
