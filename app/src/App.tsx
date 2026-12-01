import { loadCatalog } from "./state/versions";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { bootstrap, type Inst } from "./api";
import { safeInvoke } from "./lib/tauri-bridge";
import ErrorBoundary from "./lib/ErrorBoundary";
import TitleBar from "./components/TitleBar";
import Sidebar from "./components/Sidebar";
import AccountModal, { useAccounts } from "./components/AccountModal";
import OnboardingWizard from "./components/OnboardingWizard";
import { useAppearance, setAppearance } from "./state/appearance";
import UpdateBanner, { APP_VERSION, UpdateStatus, useAppUpdate } from "./components/UpdateBanner";
import UpdateModal from "./components/UpdateModal";
import { LaunchCrashModal } from "./components/LaunchProgress";
import { skinById, skinSrc, useLocker } from "./locker/catalog";
import { useSettings } from "./store";
import { startGameWatch, useGame } from "./state/game";
import { launchGame } from "./state/launch";
import CommandPalette from "./components/CommandPalette";
import { ConsoleDrawer } from "./components/Preflight";
import Home from "./screens/Home";
import Mods from "./screens/Mods";
import Keybinds from "./screens/Keybinds";
import Settings from "./screens/Settings";
import Instances from "./screens/Instances";
import Themes from "./screens/Themes";
import Profiles from "./screens/Profiles";
import HudStudio from "./screens/HudStudio";
import { getClient, startGameConfigSync, useClient } from "./state/client";
import { ProfileManager } from "./components/ProfileManager";

// The only screen that owns a WebGL context. Loaded on demand, unmounted (and its context released) on leaving.
const Cosmetics = lazy(() => import("./screens/Cosmetics"));

export type Boot = { version: string; setupDone: boolean; account: { username?: string }; instances: Inst[] };
const ROUTES = ["home", "mods", "instances", "hud", "cosmetics", "preferences", "keybinds", "profiles", "themes"] as const;

function useRoute() {
  const read = () => { const r = location.hash.replace(/^#\/?/, "").split(/[/?]/)[0]; return r === "settings" ? "preferences" : (ROUTES as readonly string[]).includes(r) ? r : "home"; };
  const [r, setR] = useState(read);
  useEffect(() => { const f = () => setR(read()); addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []);
  return [r, useCallback((to: string) => { location.hash = "/" + to; }, [])] as const;
}

export default function App() {
  const [page, go] = useRoute();
  const [boot, setBoot] = useState<Boot | null>(null);
  const [acct, setAcct] = useState(false), [wizard, setWizard] = useState(false);
  const ap = useAppearance();
  const locker = useLocker();
  const s = useSettings(), client = useClient();
  const accounts = useAccounts(boot?.account?.username);
  const [palette, setPalette] = useState(false), [consoleOpen, setConsoleOpen] = useState(false), [profilesOpen, setProfilesOpen] = useState(false);
  const game = useGame();

  useEffect(() => {
    bootstrap()
      .then((b: any) => { setBoot(b); })
      .catch(() => setBoot({ version: APP_VERSION, setupDone: true, account: {}, instances: [] }));
  }, []);
  useEffect(() => { if (boot) requestAnimationFrame(() => requestAnimationFrame(() => { void safeInvoke("app_ready", {}, null); })); }, [boot !== null]);
  useEffect(() => { void startGameWatch(); void loadCatalog(); }, []);
  useEffect(() => startGameConfigSync(), []);
  // Always-on-top is opt-in: the window starts normal (Rust re-asserts false) and only an explicit Preferences choice turns it on again.
  useEffect(() => { if (getClient().prefs.alwaysOnTop) void safeInvoke("set_window_always_on_top", { alwaysOnTop: true }, null); }, []);
  useEffect(() => { document.documentElement.classList.toggle("reduce", s.reduceMotion); }, [s.reduceMotion]);
  const upd = useAppUpdate(s.checkUpdates);
  const [updOpen, setUpdOpen] = useState(false);
  useEffect(() => { const f = () => setUpdOpen(true); addEventListener("luminos:update", f); return () => removeEventListener("luminos:update", f); }, []);
  useEffect(() => { const f = () => setWizard(true); addEventListener("luminos:wizard", f); return () => removeEventListener("luminos:wizard", f); }, []);
  useEffect(() => { const f = () => setAcct(true); addEventListener("luminos:accounts", f); return () => removeEventListener("luminos:accounts", f); }, []);
  // Ctrl+K (or Cmd+K) toggles the command palette from anywhere; the other surfaces ask through window events.
  useEffect(() => { const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette((o) => !o); } }; addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, []);
  useEffect(() => { const f = () => setPalette(true); addEventListener("luminos:palette", f); return () => removeEventListener("luminos:palette", f); }, []);
  useEffect(() => { const f = () => setConsoleOpen(true); addEventListener("luminos:console", f); return () => removeEventListener("luminos:console", f); }, []);
  useEffect(() => { const f = () => setProfilesOpen(true); addEventListener("luminos:profiles", f); return () => removeEventListener("luminos:profiles", f); }, []);
  const instances = boot?.instances;
  // Quick Join from anywhere (Command Palette): start Minecraft straight into the server.
  useEffect(() => { const f = (e: Event) => { const d = (e as CustomEvent<{ address: string; name: string }>).detail; if (d && game.status === "idle") { go("home"); void launchGame(instances ?? [], { label: d.name, quick: d.address }); } }; addEventListener("luminos:join", f); return () => removeEventListener("luminos:join", f); });
  useEffect(() => { const f = () => { if (game.status === "idle") { go("home"); void launchGame(instances ?? []); } }; addEventListener("luminos:launch", f); return () => removeEventListener("luminos:launch", f); });
  const forced = new URLSearchParams(location.search).has("onboardingStep") || new URLSearchParams(location.search).has("wizstep");
  const showWizard = wizard || forced || !ap.seenOnboarding;
  const closeWizard = useCallback(() => { setWizard(false); setAppearance({ seenOnboarding: true }); void safeInvoke("set_setting", { key: "setup_done", value: true }, null); }, []);
  const closeAccount = useCallback(() => { setAcct(false); void safeInvoke("set_setting", { key: "setup_done", value: true }, null); }, []);

  if (!boot) return <div className="w-screen h-screen" style={{ background: "var(--bg)" }} />;
    const version = client.prefs.gameVersion;

  return (
    <div className="app-canvas w-screen h-screen overflow-hidden flex flex-col select-none antialiased" style={{ background: "var(--bg)", color: "var(--fg)" }}>
      <TitleBar version={APP_VERSION} cluster={`Minecraft ${version} · Ready to play`} onWizard={() => setWizard(true)} onPalette={() => setPalette(true)} />
      <div className="relative z-[1] flex-1 min-h-0 flex">
      <Sidebar page={page} go={go} name={accounts.current.name} skin={skinSrc(skinById(locker.skin))} kind={accounts.current.kind} version={version} instances={boot.instances} onAccount={() => setAcct(true)} update={<UpdateStatus u={upd} current={APP_VERSION} onOpen={() => { sessionStorage.setItem("luminos.settings.tab", "updater"); if (page === "preferences") location.reload(); else go("preferences"); }} />} />
      <main className="relative z-[1] flex-1 min-w-0 min-h-0 flex flex-col">
        <UpdateBanner u={upd} onOpen={() => setUpdOpen(true)} />
        <div className="flex-1 min-h-0" key={page}>
        <div className="h-full min-h-0 screen">
          <ErrorBoundary label={page} resetKey={page}>
            <Suspense fallback={null}>
              {page === "home" && <Home boot={boot} go={go} />}
              {page === "hud" && <HudStudio go={go} />}
              {page === "instances" && <Instances boot={boot} />}
              {page === "mods" && <Mods />}
              {page === "keybinds" && <Keybinds />}
              {page === "profiles" && <Profiles go={go} />}
              {page === "cosmetics" && <Cosmetics />}
              {page === "themes" && <Themes />}
              {page === "preferences" && <Settings />}
            </Suspense>
          </ErrorBoundary>
        </div>
        </div>
      </main>
      </div>
      {updOpen && <UpdateModal u={upd} onClose={() => setUpdOpen(false)} />}
      {showWizard && <OnboardingWizard onClose={closeWizard} />}
      {acct && <AccountModal onClose={closeAccount} />}
      {profilesOpen && <ProfileManager onClose={() => setProfilesOpen(false)} />}
      {consoleOpen && <ConsoleDrawer onClose={() => setConsoleOpen(false)} />}
      {palette && <CommandPalette onClose={() => setPalette(false)} go={go} />}
      <LaunchCrashModal />
    </div>
  );
}
