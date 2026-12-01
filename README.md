<div align="center">

<img src="site/public/luminos-512.png" width="96" alt="Luminos">

# Luminos

**A fast Minecraft launcher and in-game client, built on a Rust engine.**

[![Version](https://img.shields.io/badge/v5.9.0-Latest-2B4BFF)](https://github.com/prashantchataut/Luminos/releases/tag/v5.9.0)
[Download v5.9.0](https://github.com/prashantchataut/Luminos/releases/tag/v5.9.0) · [All releases](https://github.com/prashantchataut/Luminos/releases/latest) · [Website](https://prashantchataut.github.io/Luminos/)

<img src="docs/screenshots/v5.9/02-launcher-home.png" width="860" alt="Luminos launcher home with the Launch Luminos button, the active profile pill and the live server strip">

</div>

## Download

Assets are attached to the [v5.9.0 release](https://github.com/prashantchataut/Luminos/releases/tag/v5.9.0) by the release workflow, with `SHA256SUMS.txt` and build attestations:

| File | What it is |
|---|---|
| `Luminos-Setup.exe` | Windows installer (per-user, no admin). Unsigned. |
| `Luminos_5.9.0_x64-setup.exe` | The same installer under a version-named file, for links that must never move |
| `Luminos-Setup-latest.exe` | The same installer again, for links that name the newest file |
| `Luminos_5.9.0_x64_en-US.msi` | MSI package, for managed installs |
| `Luminos-Portable.zip` | Portable build |
| `luminos-client-5.9.0.jar` | The in-game client (Fabric), for Minecraft 1.21.11 |
| `latest.json` | The release manifest, generated from the staged files with their SHA-256 |

The workflow fails the release if the installer is missing or smaller than 5 MB, so this page cannot advertise a download that 404s.

If an installer is missing from the page, the CI build for the tag has not finished yet. See the [Actions tab](https://github.com/prashantchataut/Luminos/actions/workflows/release.yml).

## What is new in 5.9.0

- **Profiles.** Four built-in setups plus your own, each owning a Minecraft version, 2–16 GB of heap, a JVM flag preset, the client modules that switch on with it and the Modrinth mods it adds. Clone, export/import JSON, open the folder, switch from the Home launch bar or `Ctrl+K`. Classic PvP (1.8.9) is listed and honest about not being launchable: Fabric Loader needs 1.14 or newer.
- **Crash Doctor.** Reads the live log and the newest crash report and offers the repairs the engine can really do: isolate a mod behind a `MixinApplyError` into `mods-disabled/`, switch the Java an `UnsupportedClassVersionError` asks for, raise the heap after an `OutOfMemoryError`, re-download libraries whose SHA-1 no longer matches, install a missing dependency. A failure with no safe fix gets the report, not a button.
- **Servers.** A real Server List Ping from your own machine (Hypixel, MCC Island, Hoplite, Wynncraft, CubeCraft and your pins), a live strip on Home, a full list with ping and population, and Quick Play that uses `--quickPlayMultiplayer` on 1.20+ and `--server`/`--port` on older builds. Nothing is cached: an unchecked row says so.
- **A downloadable installer, guaranteed.** NSIS and MSI are both built, published under fixed names, and the release job aborts if the installer is not a real bundle.
- The v5.8.0 in-game startup screen, mod menu, HUD Studio, wardrobe and emblem are unchanged.

## What was new in 5.8.0

- **In-game startup screen rebuilt.** Custom night-sky artwork with parallax, vignette and a still starfield; a glass utility bar (version, account, engine status, surface mode, language, options, quit); the dithered-moon lockup; Singleplayer, Multiplayer, Luminos Mods, HUD Studio, Native Engine and Wardrobe & Capes; a quick-status card with a three-way preset switcher; and a character and cape card.
- **In-game mod menu** at 1280 by 760 on the 1920 by 1080 virtual canvas: 230 px sidebar, All / Enabled / Favorites pills, live search, profile switcher, new **Native Engine** and **Bundled Stack** views, card body opens settings and only the switch toggles.
- **Soft Glass or Matte Solid** surface mode in the in-game client, stored in the client config.
- **Honest renders.** The v5.7 "in-game" screenshots were drawn by the retired v4.4 views. The 09 and 10 images now come from the real `StartupMenu` and `ModMenuPanel` classes through the headless test backend.
- Counts shown are real: 42 client modules, 27 bundled performance mods, and the engine's own performance toggles.

## Screenshots (v5.9)

Launcher views are browser renders with demo data at 1280 x 800. The two in-game images are offscreen renders of the client's real layout code (Gradle `renderPreview`), not captures of a running game.

| | |
|---|---|
| <img src="docs/screenshots/v5.9/03-launcher-version-switcher-open.png"> Version, profile and engine switcher | <img src="docs/screenshots/v5.9/04-launcher-signin-modal.png"> Sign-in |
| <img src="docs/screenshots/v5.9/05-launcher-launching-progress.png"> Launching (demo data) | <img src="docs/screenshots/v5.9/06-launcher-profiles.png"> Profiles |
| <img src="docs/screenshots/v5.9/07-launcher-servers.png"> Servers and quick play | <img src="docs/screenshots/v5.9/08-launcher-crash-doctor.png"> Crash Doctor |
| <img src="docs/screenshots/v5.9/09-launcher-wardrobe-capes.png"> Wardrobe and capes | <img src="docs/screenshots/v5.9/01-onboarding-wizard.png"> Setup wizard |
| <img src="docs/screenshots/v5.9/09-ingame-startup-menu.png"> In-game startup menu (unchanged from 5.8.0) | <img src="docs/screenshots/v5.9/10-ingame-mod-menu.png"> In-game mod menu (unchanged from 5.8.0) |
| <img src="docs/screenshots/v5.9/11-website-showcase.png"> Website | |

## Build and test

```bash
# engine (Rust)
cd launcher && cargo test -p luminos-core -p luminos-auth
# real boot: live version list, Fabric, real JVM, generated @argfile (needs network)
cargo test -p luminos-core --test e2e_real_jvm_boot -- --ignored --nocapture
# launcher UI
cd app && npm ci && npm test && npm run build
# in-game client (JDK 21 or newer, see client/README)
cd client && ./gradlew clean build test --no-daemon
# website, and the repo-wide gate
cd site && npm ci && npm run build
node scripts/verify-zero-slop.mjs
# v5.8 renders (needs `npx vite preview --port 4173` in app/)
cd app && node tools/rounds-v58.mjs 1
```

## Status and limits

See [STATUS.md](STATUS.md) and [CONTINUITY.md](CONTINUITY.md). Nothing here has been driven by a human on a real Windows desktop yet: the Tauri crate is compiled and tested by CI, not by hand. Sign-in against live Microsoft and Ely.by accounts is untested end to end.

Luminos never bundles Mojang assets; everything is downloaded from Mojang's official endpoints at runtime. Offline accounts do not bypass server authentication. Luminos is proprietary, see [LICENSE](LICENSE).
