import { useState } from "react";
import { Frame } from "./ui";

const shot = (n: string) => `${import.meta.env.BASE_URL}screenshots/v5.9/${n}.png`;
const tabs = [
  { id: "profiles", tab: "Profiles", title: "Four built-in profiles, and as many of your own as you like.", body: "Each profile carries its Minecraft version, RAM from 2 to 16 GB, a JVM flag preset, the client modules it turns on and its Modrinth mods. Switch from the pill on the launch bar or with Ctrl+K; clone, export and import as JSON, or open the instance folder.", img: "03b-launcher-profile-manager", alt: "Profile manager with the Competitive PvP profile selected" },
  { id: "doctor", tab: "Crash Doctor", title: "It reads the crash, then offers the one fix that fits.", body: "Java mismatch, out of memory, corrupted libraries, missing native DLLs, an incompatible mod set or a Mixin error. Each finding shows the log line behind it and one button: repair and re-verify, switch Java, raise RAM, isolate the mod, or copy the report.", img: "05d-launcher-crash-doctor", alt: "Launch error with the Crash Doctor card offering to raise RAM" },
  { id: "quickplay", tab: "Quick-Play servers", title: "Pin a server, see it live, join in one click.", body: "A real Server List Ping shows latency, players and the MOTD. Quick Join starts Minecraft straight in with --quickPlayMultiplayer on 1.20 and the 26.x line, or --server and --port on older versions.", img: "02-launcher-home", alt: "Launcher home with the Profile pill and the Quick-Play servers strip" },
  { id: "startup", tab: "Startup screen", title: "The in-game startup screen, unchanged from 5.8.", body: "Night-sky artwork with parallax, a glass utility bar and the dithered-moon lockup. This release did not touch the client UI; the image is the 5.8 render of the real client classes.", img: "09-ingame-startup-menu", alt: "In-game startup screen" },
  { id: "modmenu", tab: "Mod menu", title: "42 modules, a native engine view, a bundled stack view.", body: "A 1280 by 760 menu on the 1920 by 1080 virtual canvas. Click a card body to open its settings; only the switch on the right toggles the module.", img: "10-ingame-mod-menu", alt: "In-game mod menu" },
  { id: "versions", tab: "2026 versions", title: "26.1.2, 26.1, 1.21.11 and the classics, unclipped.", body: "A portal at z-index 9999 that no panel can clip: a short featured list first, every release one click away, and the Java version each one needs.", img: "03-launcher-version-switcher-open", alt: "Version switcher open over the launcher" },
  { id: "signin", tab: "3-method sign-in", title: "Microsoft, instant offline, or Ely.by.", body: "Microsoft sign-in opens in its own Luminos window and catches the redirect itself, or you can paste the address. Offline is one click with a name.", img: "04-launcher-signin-modal", alt: "Sign-in dialog" },
] as const;

export default function V59() {
  const [i, setI] = useState(0);
  const t = tabs[i];
  return (
    <section id="v59" aria-label="What is new in v5.9.0" className="relative px-4 py-20 md:px-10">
      <div className="mx-auto max-w-[1180px]">
        <p className="text-[0.8125rem] font-medium text-mute">New in v5.9.0</p>
        <h2 className="mt-2 text-[clamp(2rem,4.5vw,3.25rem)] font-semibold leading-[1.05] tracking-tight">What’s new in 5.9.0</h2>
        <p className="mt-4 max-w-[60ch] text-[1rem] leading-relaxed text-mute">Profiles, a Crash Doctor and one-click server Quick Join, on top of the 5.8 in-game client.</p>
        <div role="tablist" aria-label="v5.9.0 features" className="mt-8 flex flex-wrap gap-2">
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
        <p className="mt-6 text-[0.8125rem] leading-relaxed text-mute">Launcher views are captured in a browser with demo data at 1280 by 800. In-game views are the 5.8 offscreen renders of the real client classes at 1920 by 1080 (the client UI is unchanged in 5.9), not screenshots of the running game. Not yet run on a real Windows desktop by us.</p>
      </div>
    </section>
  );
}
