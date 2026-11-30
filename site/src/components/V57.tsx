import { useState } from "react";
import { Frame } from "./ui";

const shot = (n: string) => `${import.meta.env.BASE_URL}screenshots/v5.7/${n}.png`;
const tabs = [
  { id: "home", tab: "Pre-flight bar", title: "Everything a launch depends on, under the Launch button.", body: "Launch Luminos sits beside a version switcher with its own hit area. Below it: the active account, Java and memory with a Ready pill, and a Console toggle. Nothing fails silently: preparing, running and error each have their own state.", img: "02-launcher-home", alt: "Launcher home with the Launch Luminos button and the account, Java and RAM, and Console pills" },
  { id: "versions", tab: "2026 versions", title: "26.1.2, 26.1, 1.21.11 and the classics, unclipped.", body: "A portal at z-index 9999 that no panel can clip: a short featured list first, every release one click away, a search box, a Java badge and a Ready pill per row. Versions Fabric cannot start, like 1.8.9, are shown disabled with the reason instead of failing at launch.", img: "03-launcher-version-switcher-open", alt: "Version switcher with Latest 2026 and 1.21.x releases and Popular Competitive and Modded groups" },
  { id: "signin", tab: "3-method sign-in", title: "Microsoft, instant offline, or Ely.by.", body: "Microsoft sign-in opens in its own Luminos window, catches the redirect itself, then runs the Xbox Live, XSTS and Minecraft Services exchange; a paste-the-address fallback uses your browser. Offline is one click and a name (3 to 16 characters). Ely.by signs in against its authserver. Launching with no account creates an offline Player profile and starts the game.", img: "04-launcher-signin-modal", alt: "Sign-in modal with offline, Microsoft and Ely.by tabs" },
  { id: "palette", tab: "Ctrl+K", title: "Every action in one keystroke.", body: "Launch, switch version, switch between Soft Glass and Matte Solid, change account, apply an optimization profile, or jump to any screen. Arrow keys to move, Enter to run, Escape to close.", img: "05b-launcher-command-palette", alt: "Command palette listing version switches and surface modes" },
  { id: "launch", tab: "Launch states", title: "Real progress, real speed, a log one click away.", body: "Stage name, a progress bar, and download speed in MB/s measured from the engine's own byte counter, with Console and Cancel. The Live Game Log drawer has Copy Log, Errors Only, Verify & Repair and Open Folder.", img: "05c-launcher-console-drawer", alt: "Live game log and diagnostics drawer over a launch error banner" },
  { id: "mods", tab: "Modules & engine", title: "64 modules, 30 bundled mods, 10 optimization subsystems.", body: "Module cards with on/off bars, a Modrinth browser, and an engine profile per cluster. Competitive FPS, Low Latency and Balanced are one palette command away.", img: "06-launcher-mods", alt: "Mods screen with module cards" },
  { id: "wardrobe", tab: "Wardrobe", title: "3D skins and capes.", body: "A live 3D stage and a locker of capes, wings and skins.", img: "08-launcher-wardrobe-capes", alt: "Wardrobe with a 3D character and cape locker" },
] as const;

export default function V57() {
  const [i, setI] = useState(0);
  const t = tabs[i];
  return (
    <section id="v57" aria-label="What is new in v5.7.0" className="relative px-4 py-20 md:px-10">
      <div className="mx-auto max-w-[1180px]">
        <p className="text-[0.8125rem] font-medium text-mute">New in v5.7.0</p>
        <h2 className="mt-2 text-[clamp(2rem,4.5vw,3.25rem)] font-semibold leading-[1.05] tracking-tight">What’s new in 5.7.0</h2>
        <p className="mt-4 max-w-[60ch] text-[1rem] leading-relaxed text-mute">2026 Minecraft support, a launch that always shows its state, an embedded Microsoft sign-in window, and a keyboard-first launcher.</p>
        <div role="tablist" aria-label="v5.7.0 features" className="mt-8 flex flex-wrap gap-2">
          {tabs.map((x, n) => (
            <button key={x.id} role="tab" aria-selected={n === i} onClick={() => setI(n)} className={`h-10 rounded-full px-4 text-[0.875rem] transition-colors ${n === i ? "bg-white text-black" : "bg-white/5 text-mute hover:bg-white/10"}`}>{x.tab}</button>
          ))}
        </div>
        <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,340px)_1fr] lg:items-start">
          <div role="tabpanel">
            <h3 className="text-[1.5rem] font-semibold leading-tight">{t.title}</h3>
            <p className="mt-4 text-[0.95rem] leading-relaxed text-mute">{t.body}</p>
          </div>
          <Frame src={shot(t.img)} alt={t.alt} />
        </div>
        <p className="mt-6 text-[0.8125rem] leading-relaxed text-mute">Captured in a browser with demo data at 1280 by 800. Not yet run on a real Windows desktop by us; the engine’s real JVM boot test passes in CI and locally.</p>
      </div>
    </section>
  );
}
