<div align="center">

<img src="site/public/luminos-512.png" width="96" alt="Luminos">

# Luminos

**A fast Minecraft launcher and in-game client, built on a Rust engine.**

[![Version](https://img.shields.io/badge/v5.7.0-Latest-2B4BFF)](https://github.com/prashantchataut/Luminos/releases/tag/v5.7.0)
[Download v5.7.0](https://github.com/prashantchataut/Luminos/releases/tag/v5.7.0) · [All releases](https://github.com/prashantchataut/Luminos/releases/latest) · [Website](https://prashantchataut.github.io/Luminos/)

<img src="docs/screenshots/v5.7/02-launcher-home.png" width="860" alt="Luminos launcher home with the Launch Luminos button and pre-flight bar">

</div>

## Download

Assets are attached to the [v5.7.0 release](https://github.com/prashantchataut/Luminos/releases/tag/v5.7.0) by the release workflow, with `SHA256SUMS.txt` and build attestations:

| File | What it is |
|---|---|
| `Luminos-Setup.exe` | Windows installer (per-user, no admin). Unsigned. |
| `Luminos-Portable.zip` | Portable build |
| `luminos-client-5.7.0.jar` | The in-game client (Fabric), for Minecraft 1.21.11 |
| `luminos-client-5.7.0-mc26.3.jar` | The in-game client for 26.3 |
| `latest.json` | The release manifest the website and updater read |

If an installer is missing from the page, the CI build for the tag has not finished yet. See the [Actions tab](https://github.com/prashantchataut/Luminos/actions/workflows/release.yml).

## What is new in 5.7.0

- **Microsoft sign-in window**: "Sign in with Microsoft" opens a Luminos window on Microsoft's page, catches the `oauth20_desktop.srf?code=` redirect itself, closes, and runs Xbox Live, XSTS and Minecraft Services. "Use my browser instead" keeps the paste-the-address path. The built-in application id is `00000000402b5328` (the Minecraft Launcher's public id, legacy `login.live.com` flow, scope `service::user.auth.xboxlive.com::MBI_SSL`, ticket `t=`). Set `LUMINOS_MS_CLIENT_ID` to use your own Azure app instead; see [docs/MICROSOFT_AUTH.md](docs/MICROSOFT_AUTH.md).
- **Version preference flag**: `userManuallySelectedVersion` replaces `pinned`. A stale `1.21.4` default migrates to the newest release unless you chose it by hand.
- **Explicit IPC contract**: every Tauri command uses `rename_all = "camelCase"`, and `node scripts/audit-ipc.mjs` fails if the UI calls a command that is not in `generate_handler!`.
- **Version switcher labels** shortened so they no longer collide with the Java badge.
- Everything from 5.6 stays: pre-flight bar, four launch states with MB/s, Live Game Log drawer, Ctrl+K palette, unclipped version portal, `javaw.exe` without `CREATE_NO_WINDOW`.

## Features

- **Minecraft 2026 and 1.21.x**: `26.x` (including `26.1.2` and `26.1`), `1.21.11` down to `1.16.5`, from Fabric Meta and Mojang's manifest, with a built-in list when offline. Java 25, 21, 17 and 8 are picked from Mojang's version JSON and downloaded on demand.
- **Windows `@argfile` launch engine**: the deduplicated classpath is written to `luminos-classpath.args` in the instance folder, so long classpaths never hit the Windows command-line limit.
- **Three ways to sign in**: Microsoft (embedded sign-in window, or your browser with a paste-the-address fallback, then Xbox Live, XSTS, Minecraft Services), instant Offline (3 to 16 characters, deterministic UUID v3 `OfflinePlayer:<name>`), and Ely.by (`authserver.ely.by`). Launching with no account creates an offline `Player`.
- **Soft Glass and Matte Solid** surfaces, switchable in Settings or from Ctrl+K.
- **Performance stack**: Sodium, Lithium, FerriteCore, ImmediatelyFast and friends, resolved from Modrinth per version and checked against the loader before launch.
- **Client modules, HUD Studio, keybinds, 3D skins and capes, Modrinth browser.**
- **Not supported, on purpose**: Minecraft 1.8.9 and anything before 1.14. Fabric Loader cannot start them, so the picker shows 1.8.9 disabled with the reason instead of offering a launch that fails.

## Screenshots (v5.7)

Launcher views are browser renders with demo data at 1280 x 800. The two in-game images are offscreen renders of the client's real layout code (Gradle `renderPreview`), not captures of a running game.

| | |
|---|---|
| <img src="docs/screenshots/v5.7/03-launcher-version-switcher-open.png"> Version switcher | <img src="docs/screenshots/v5.7/04-launcher-signin-modal.png"> Sign-in |
| <img src="docs/screenshots/v5.7/05-launcher-launching-progress.png"> Launching (demo data) | <img src="docs/screenshots/v5.7/05b-launcher-command-palette.png"> Ctrl+K palette |
| <img src="docs/screenshots/v5.7/05c-launcher-console-drawer.png"> Console and diagnostics | <img src="docs/screenshots/v5.7/06-launcher-mods.png"> Mods |
| <img src="docs/screenshots/v5.7/07-launcher-engine.png"> Engine and instances | <img src="docs/screenshots/v5.7/08-launcher-wardrobe-capes.png"> Wardrobe and capes |
| <img src="docs/screenshots/v5.7/09-ingame-startup-menu.png"> In-game startup menu | <img src="docs/screenshots/v5.7/10-ingame-mod-menu.png"> In-game mod menu |
| <img src="docs/screenshots/v5.7/01-onboarding-wizard.png"> Setup wizard | <img src="docs/screenshots/v5.7/11-website-showcase.png"> Website |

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
# v5.7 renders (needs `npx vite preview --port 4173` in app/)
cd app && node tools/rounds-v57.mjs 1
```

## Status and limits

See [STATUS.md](STATUS.md) and [CONTINUITY.md](CONTINUITY.md). Nothing here has been driven by a human on a real Windows desktop yet: the Tauri crate is compiled and tested by CI, not by hand. Sign-in against live Microsoft and Ely.by accounts is untested end to end.

Luminos never bundles Mojang assets; everything is downloaded from Mojang's official endpoints at runtime. Offline accounts do not bypass server authentication. Luminos is proprietary, see [LICENSE](LICENSE).
