import { useState } from "react";
import { Frame } from "./ui";

const shot = (n: string) => `${import.meta.env.BASE_URL}screenshots/v5.8/${n}.png`;
const tabs = [
  { id: "startup", tab: "Startup screen", title: "The in-game startup screen, rebuilt around your artwork.", body: "Full-bleed night-sky artwork with parallax and a quiet starfield, a glass utility bar (version, account, engine status, surface mode, language, options, quit), the glowing dithered-moon lockup, and a navigation stack: Singleplayer, Multiplayer, Luminos Mods, HUD Studio, Native Engine, Wardrobe & Capes. A quick-status card switches presets; a character card shows your cape.", img: "09-ingame-startup-menu", alt: "Luminos in-game startup screen with status card, navigation stack and character card" },
  { id: "modmenu", tab: "Mod menu", title: "42 modules, a native engine view, a bundled stack view.", body: "A 1280 by 760 menu on the 1920 by 1080 virtual canvas. Click a card body to open its settings; only the switch on the right toggles it. Filter pills (All, Enabled, Favorites), live search, a profile switcher and a Soft Glass or Matte Solid switch. Native Engine lists the engine's real toggles; Bundled Stack lists the 27 mods provisioned at launch.", img: "10-ingame-mod-menu", alt: "Luminos in-game mod menu with sidebar categories and module cards" },
  { id: "home", tab: "Pre-flight bar", title: "Everything a launch depends on, under the Launch button.", body: "Launch Luminos sits beside a version switcher with its own hit area. Below it: the active account, Java and RAM readiness, and the console drawer.", img: "02-launcher-home", alt: "Launcher home with the Launch Luminos button and pre-flight strip" },
  { id: "versions", tab: "2026 versions", title: "26.1.2, 26.1, 1.21.11 and the classics, unclipped.", body: "A portal at z-index 9999 that no panel can clip: a short featured list first, every release one click away, the Java version each one needs.", img: "03-launcher-version-switcher-open", alt: "Version switcher open over the launcher" },
  { id: "signin", tab: "3-method sign-in", title: "Microsoft, instant offline, or Ely.by.", body: "Microsoft sign-in opens in its own Luminos window and catches the redirect itself, or you can paste the address. Offline is one click with a name. Ely.by uses its authentication server.", img: "04-launcher-signin-modal", alt: "Sign-in dialog with three methods" },
  { id: "mods", tab: "Mods & engine", title: "Client modules, a Modrinth browser, and the engine stack.", body: "Module cards with on/off switches, a Modrinth browser, and the bundled performance stack the launcher provisions at launch.", img: "06-launcher-mods", alt: "Launcher mods page" },
  { id: "wardrobe", tab: "Wardrobe", title: "3D skins and capes.", body: "A live 3D stage and a locker of capes, wings and skins.", img: "08-launcher-wardrobe-capes", alt: "Wardrobe with a 3D character and cape locker" }
] as const;

export default function V58() {
  const [i, setI] = useState(0);
  const t = tabs[i];
  return (
    <section id="v58" aria-label="What is new in v5.8.0" className="relative px-4 py-20 md:px-10">
      <div className="mx-auto max-w-[1180px]">
        <p className="text-[0.8125rem] font-medium text-mute">New in v5.8.0</p>
        <h2 className="mt-2 text-[clamp(2rem,4.5vw,3.25rem)] font-semibold leading-[1.05] tracking-tight">What’s new in 5.8.0</h2>
        <p className="mt-4 max-w-[60ch] text-[1rem] leading-relaxed text-mute">The in-game startup screen and mod menu, redrawn from the real client code, with a Soft Glass or Matte Solid surface switch.</p>
        <div role="tablist" aria-label="v5.8.0 features" className="mt-8 flex flex-wrap gap-2">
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
        <p className="mt-6 text-[0.8125rem] leading-relaxed text-mute">Launcher views are captured in a browser with demo data at 1280 by 800. In-game views are offscreen renders of the real client classes at 1920 by 1080, not screenshots of the running game. Not yet run on a real Windows desktop by us.</p>
      </div>
    </section>
  );
}
