import { useState } from "react";
import { Frame } from "./ui";

const shot = (n: string) => `${import.meta.env.BASE_URL}screenshots/v5.9/${n}.png`;
const tabs = [
  {
    id: "profiles",
    tab: "Profiles",
    title: "One named setup per way you play.",
    body: "A profile owns the Minecraft version, the heap (2–16 GB), the JVM flags and the client modules that switch on with it. Four ship with Luminos; clone one and change what you care about. Export and import are plain JSON you can read and edit, and every profile can open its own folder.",
    img: "06-launcher-profiles",
    alt: "Profiles screen with four setup cards showing version, memory and Java",
  },
  {
    id: "doctor",
    tab: "Crash Doctor",
    title: "A failure explained, and a button that fixes it.",
    body: "The card reads the launch log and the newest crash report, then names what went wrong in a sentence: a mixin from a mod built for another version, a Java that is too old, a heap that is too small, a jar whose hash no longer matches. Each one gets exactly one repair the engine can really carry out, and a failure it cannot fix gets the report instead of a button that does nothing.",
    img: "08-launcher-crash-doctor",
    alt: "Crash Doctor card naming an incompatible mod with an Isolate and retry button",
  },
  {
    id: "servers",
    tab: "Servers",
    title: "Live status from your own connection.",
    body: "Every row is a real Server List Ping sent from this PC, so the population and the ping are what your network sees. A server that does not answer says so, with the reason, and Quick Play starts the game with --quickPlayMultiplayer on 1.20 and newer, or --server and --port on the classic versions.",
    img: "07-launcher-servers",
    alt: "Servers screen listing live player counts and ping with join buttons",
  },
  {
    id: "installer",
    tab: "The download",
    title: "The download is the point.",
    body: "5.9.0 publishes the NSIS installer under three fixed names (Luminos-Setup.exe, Luminos_5.9.0_x64-setup.exe and Luminos-Setup-latest.exe), the MSI beside it, a portable zip and the client jars, each with a SHA-256 in one checksum file. The release job stops if the installer is not a real bundle, so a release cannot go out with a dead download button.",
    img: "09-launcher-wardrobe-capes",
    alt: "Luminos launcher with the wardrobe and cape locker, part of the same 5.9.0 build",
  },
] as const;

export default function V59() {
  const [i, setI] = useState(0);
  const t = tabs[i];
  return (
    <section id="v59" aria-label="What is new in v5.9.0" className="relative px-4 py-20 md:px-10">
      <div className="mx-auto max-w-[1180px]">
        <p className="text-[0.8125rem] font-medium text-mute">New in v5.9.0</p>
        <h2 className="mt-2 text-[clamp(2rem,4.5vw,3.25rem)] font-semibold leading-[1.05] tracking-tight">What’s new in 5.9.0</h2>
        <p className="mt-4 max-w-[60ch] text-[1rem] leading-relaxed text-mute">Profiles that keep a whole setup together, a Crash Doctor with repairs that run, live servers with quick play, and a Windows installer that is always attached.</p>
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
        <p className="mt-6 text-[0.8125rem] leading-relaxed text-mute">Launcher views are captured in a browser with demo data at 1280 by 800. A browser has no TCP socket to Minecraft servers, so the server rows in these captures say "not checked"; in the app the same rows are a live ping from your machine, and Luminos never shows a cached player count. In-game views are unchanged from 5.8.0 and are renders of the real client classes.</p>
      </div>
    </section>
  );
}
