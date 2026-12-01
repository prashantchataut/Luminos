# CONTINUITY.md — Luminos Launcher progress log

> **Read this first, update it last.** Every session starts by reading this file and ends by updating it.
> Rules for agents live in [`AGENTS.md`](AGENTS.md). Research and ideas live in [`docs/RESEARCH.md`](docs/RESEARCH.md).

## Vision
Luminos is a light, fast, **all-Rust** Minecraft Java launcher with a dithered-blue identity, built-in mod library
(Modrinth), auto-updating content, per-instance isolation, playtime tracking, a skin studio, and a one-click optimised
"Luminos Client" bundle (Fabric + Sodium, Lithium, Entity Culling, Armor HUD, Mod Menu, …).

## Repository map
| Path | What |
|---|---|
| `launcher/crates/luminos-core` | Headless engine (no UI): instances, Mojang/Fabric/Quilt metadata, downloader, Java, launch, Modrinth, content manager, `.mrpack` import, playtime, skins, preset, news |
| `launcher/crates/luminos-app` | egui desktop UI (`luminos` binary) + headless screenshot renderer (`luminos-shots`) |
| `docs/screenshots/` | PNG renders of every screen, produced by `luminos-shots` from the *real* UI |
| `site/` (Vite + React + Tailwind) | GitHub Pages website; screenshots are copied in from `docs/screenshots` by the Pages workflow |
| `client/` | Luminos Client Fabric HUD mod |
| `installer/` | Inno Setup script for `Luminos-Setup.exe` |
| `brand/`, `tools/make_brand.py` | Logo (SVG/PNG/ICO) + installer art, generated from one pixel grid |
| `.github/workflows/` | `ci.yml` (fmt/clippy/test, 3 OSes), `pages.yml` (site deploy), `release.yml` (tag `v*` → Windows installer + Linux tarball), `client.yml` (HUD mod jar) |

## Status legend
✅ done & verified · 🟡 written, not yet verified end-to-end · ⬜ planned

## Session 5.7.0: embedded Microsoft window, lockstep bump, release (branch release/v5.7.0-production)
- Done and run (Linux sandbox): `cargo test -p luminos-core` (170 pass); `test_e2e_real_fabric_jvm_boot --ignored` booted real Fabric on 26.3 and 26.1.2 (Java 25) and 1.21.11 (Java 21) from the generated `@luminos-classpath.args` (`Loading Minecraft <v> with Fabric Loader 0.20.1`); `./gradlew clean build test` for `client/`; `scripts/audit-ipc.mjs` (73 handlers, 0 missing); zero-slop gate 0 violations; app + site builds; 3 render rounds (`artifacts/renders/round1..3`, finals in `docs/screenshots/v5.7/`).
- New: `msauth` legacy `login.live.com` flow with built-in id `00000000402b5328` (owner's instruction, supersedes the 5.5 "never embed" note; risk in docs/MICROSOFT_AUTH.md), Tauri `ms_auth_window` (WebviewWindow + `on_navigation`), `userManuallySelectedVersion`, `scripts/audit-ipc.mjs`, `app/tools/rounds-v57.mjs`.
- Decisions kept: 1.8.9 stays disabled (Fabric Loader needs 1.14+; Legacy Fabric is not implemented); the client jar manifest range stays exact per build (widening `minecraft` to `>=1.21 <=26.99` would load a 1.21.11 jar on versions its mixins do not match); `launcher` default follows the newest live release (26.3) rather than 26.1.2.
- 🟡 Not verified: the Tauri crate was not compiled in this sandbox (no webkit2gtk), CI's Windows job is the check; no real Windows launch, no live Microsoft or Ely.by sign-in.

## Session 5.5.0: launch/auth/versions hotfix (branch fix/v5.5-launch-auth-2026-versions-hotfix, PR #27)
- Done and run: `cargo test -p luminos-core` (167 unit + integration, `--no-fail-fast`, all pass); `test_e2e_real_fabric_jvm_boot --ignored` booted real Fabric on Minecraft 26.3 / Java 25 (Linux) and saw `Loading Minecraft 26.3 with Fabric Loader 0.20.1` (log in `docs/renders/v5.5-hotfix/logs/`); invoke audit: all 45 commands the UI calls are in `generate_handler!` (72 registered); `verify-v2.1-fixes.mjs` 28/28.
- CI fixes this session: version bump 5.3.0 -> 5.5.0 (also refreshes both Cargo.lock files so `--locked` passes); `login.live.com` registered in `netaudit` (+ regenerated `site/src/lib/hosts.json`); memguard test no longer assumes a roomy PC; `release.yml` PR builds stamp the version from `client/gradle.properties` instead of a hard-coded 0.6.0.
- Microsoft sign-in: still needs a Luminos-owned Azure client id (`LUMINOS_MS_CLIENT_ID`, see `docs/MICROSOFT_AUTH.md`). The official Minecraft Launcher id (`00000000402b5328`) is deliberately NOT embedded: it is another application's identity (AGENTS.md rule 6). Offline and Ely.by sign-in need no id.
- `site/public/release.json` and `client/client-compat.json` are NOT bumped: they link to v5.5.0 assets that exist only after the release is published (the release workflow regenerates them).
- 🟡 Not verified: anything on a real Windows PC (Launch click, game window, Microsoft or Ely.by sign-in against live services); Tauri crate was not compiled in this sandbox (CI Windows job is the check). `capture` (theme-regression) has failed on every PR since v5-part3 (2px timing diffs, also reproduced on main's build locally); not caused by this PR, not fixed.
- Known UI nit: the version popover's top edge overlaps the title-bar status text on a 1280x800 window.

## Session 5.1.0: human-craft launcher overhaul (branch feat/v5.1-human-curvy-launcher-overhaul)
- Done and run: `tsc` + `vite build` for app and site, `npm test` in app, 3 Playwright rounds (`docs/design/rounds/v5.1-r*`), final renders in `docs/renders/v5.1-launcher/` and `site/public/renders/v5/`. Critique: `docs/design/v5.1-human-craft-critique.md`.
- 🟡 Not run here: `cargo test --workspace`, `./gradlew test build` (no cargo or JDK in this sandbox), the Tauri shell on real Windows. `client/` is unchanged.
- 🟡 `node scripts/verify-zero-slop.mjs`: 0 emojis, 0 slop phrases, 0 hits in `app/`; 25 "OneConfig" identifier hits remain in `client/` Java (same count on main, left alone to keep the in-game client intact).
- New: `app/src/themes/craft.css` (loaded after index.css from main.tsx), `components/Arc.tsx`, `tools/rounds-v51.mjs`.

## Session 4.5.0: window fix, version/preset switcher, headless client tests
- Done and run: client `./gradlew build` on JDK 25 (9 JUnit tests pass, jar built), 3 render rounds in `docs/design/rounds/mc-*-{1,2,3}.png` (viewed, distinct hashes), app `tsc` + `vite build`, site `vite build`.
- Launcher: custom title bar (decorations off) with minimize/maximize/close + drag region; window 1200x720 (min 960x580), always-on-top off and re-asserted, clamped to 88% of the monitor in Rust; Version (1.21.4..1.19.4) / Engine preset / Window mode selectors on Home and Preferences, saved via `save_launcher_config`; launch now resolves/creates the Fabric instance for the exact selected version.
- 🟡 Not run: `app/src-tauri` was not compiled locally (no cargo/webkit; CI first), `cargo test` not run locally, launcher Playwright rounds not run (headless Chromium lacks system libs here), nothing launched in a real Minecraft, launcher window behaviour on real Windows not seen.
- 🟡 The in-game client targets Minecraft 1.21.11; the launcher can start older Fabric versions but Luminos Client does not load there.
- Engine preset and window mode are exported to the game as LUMINOS_ENGINE_PRESET / LUMINOS_WINDOW_MODE env vars; the client does not read them yet.
- Safe-RAM slider unchanged (1024..3072, memguard rule); the brief's 512 MB floor was not applied.

## Session 4.2.0: memory crash, stale client jar, real title buttons, calmer launcher
- Done and run: `memguard` (core, 5 unit tests, Windows branch type-checked with rustc), `launch_watch` purge tests (10), `perfconfig` test, Gradle build of `client` (1.21.11) and `client26` (26.3) on JDK 25, app `tsc` + `vite build`, 3 real Playwright rounds (`docs/design/rounds/`), `node scripts/verify-v4.2.mjs`.
- 🟡 Not run: `app/src-tauri` was not compiled locally (no webkit here; CI first), the title mixin and buttons were never launched in a real game, Windows `GlobalMemoryStatusEx` path never executed, OneClient screenshots never seen.
- Heap rule now: Xms 512M, Xmx = min(requested, 55% free RAM) clamped 1024..3072. Anyone asking for more than 3 GB is capped on purpose.

## Session 2.2.0: logo restore, user art, client window/title, Showdown Studio, updater (see docs/STATUS_v2.2.md)
- Restored the dithered-moon logo (v2.1.0 had replaced it). Wired the `be42463` art; audit in docs/design/USER_ART_AUDIT.md.
- Client: `WindowBrand` (GLFW title + icon), `LuminosTitleScreen` rebuilt on `addRenderableWidget` (Mojang mappings; the brief's Yarn names map 1:1). Gradle build passes on JDK 25.
- Rust: `check_app_update`, `install_app_update`, `start_microsoft_device_login`, `open_external` (not compilable here; CI first).
- App: Showdown Studio, 10 capes, 16 generated skins, Bento Mods, wizard, update banner. Wings/pets removed.
- Open: no screenshots of the new UI (no usable headless browser), nothing launched in a real game, no MS app id.

## Session 9: one product, honest basics, plan for 10-14 (launcher 0.5.0, PR #9)
Handover: `docs/START_HERE.md`. Plan: `docs/PLAN_SESSIONS.md`. Parity list: `docs/ONECLIENT_PARITY.md`.
- Verified: v0.5.0 installer checksum; live updater path; 59 core tests (10 new); static network audit; CI green on PR and main; screenshots viewed (skins, client, settings, setup).
- Built: `update.rs`, `storage.rs`, `namecheck.rs`, `offlineskin.rs`, `cosmetics.rs` (core); `maint.rs`, `pages/client.rs` (app); `tools/make_skins.py`.
- Not verified: silent install on a real PC; skin visible in a running game; whether the skin server changes anything for mods that read the profile (watch for launch regressions; setting "Show my skin and cape in game" turns it off).
- Open: everything marked "Not solved" in START_HERE.

## Session 8: first releases confirmed, Android engine stage 1b (branch `feat/android`)
Read `docs/START_HERE.md` first; it is the current handover. Owner directives and reference list: `.agents/context/OWNER_CONTEXT.md`.
- Verified `v0.4.0` (Windows): downloaded `Luminos-Setup.exe`, SHA-256 matches `SHA256SUMS.txt`. Unsigned.
- Shipped `android-v0.1.0` (APK + checksums) and `android-v0.2.0`; both built and installed on the CI emulator.
- Java 21 and 25 (Termux bionic OpenJDK) boot on the emulator; `android-runtimes-v1` release packages them for x86_64 + aarch64. aarch64 not run on a device.
- App now picks the Java major from Mojang's version JSON. Minecraft itself still does not start on Android (needs GL + window layer).
- `scripts/gate.sh` now checks every workflow on the exact HEAD commit. It still fails on purpose: ledger has ~117 open items.

## Session 7: trust layer + icon set (branch `feat/marathon-trust-and-icons`, PR #6)
Brief: `docs/BRIEF.md` (marathon v8; token line redacted). Per-item state: `docs/LEDGER.md`. Skills: `.agents/skills/` (+ `docs/DESIGN_RULES.md`).
### Done and verified (ran it in the sandbox)
- ✅ `luminos-core::netaudit`: 24-host registry, per-hop enforcement in `http.rs` (redirects are followed manually and each hop checked), plain-HTTP refused, user-typed auth servers allowed but labelled, per-host user toggles persisted in `settings.json` (`net_disabled`), activity log. 7 unit tests + 2 http tests.
- ✅ Static test `netaudit_static`: any URL literal in `launcher/crates/*/src` whose host is not registered fails (negative control run: an injected `telemetry.badhost.io` URL failed it, then reverted).
- ✅ Live test `network_audit_live` (`--ignored`): real Mojang/Fabric/Quilt/Modrinth/Adoptium/GitHub requests incl. the Adoptium -> github.com -> release-assets.githubusercontent.com redirect chain; all hosts registered, none blocked. Ran locally and it passed. The existing `live` tests also pass through the audited layer (one stale test, `first_party_client_jar_installs`, was fixed to use a Fabric 1.21.4 instance).
- ✅ UI: `Settings > Privacy > Network activity` (`pages/network.rs`), rendered by `luminos-shots` -> `docs/screenshots/21-network-activity.png` (counters come from real requests made by the shots binary).
- ✅ Site `/privacy` now renders from `site/src/lib/hosts.json` (generated by `examples/hosts_json.rs`). The old hand-written list had drifted (it named `api.github.com`, which no code uses). `tsc --noEmit` + `vite build` pass; CI diffs the JSON against the registry.
- ✅ 29 original voxel icons (`tools/make_icons.py`, `tools/test_icons.py`, `brand/icons/`); regeneration is byte-identical.
### Not verified / limits
- 🟡 The traffic test records what the HTTP layer sends, not OS-level packets; code that opens its own sockets (game server pings, Minecraft itself) is outside it. Game traffic after launch is not audited.
- 🟡 `/privacy` was type-checked and built but not viewed in a browser. Windows/macOS CI results are not known until the PR runs.
- 🟡 Redirect targets must be in the registry; a CDN change (e.g. a new GitHub asset host) will surface as a refused request, by design.
- ❌ Everything else in the ledger is open (A2-A4, B1, B3-B5, C-J). Plaintext tokens in `accounts.json` are still plaintext (A3).

## Session 6: multiplayer core, auth service, compat manifest (branch `feat/session-6-multiplayer-compat-tests`)
The sandbox now had Rust (rustup works) and a JRE, so core and UI could be built and run. Still no GPU, display, Windows, Android SDK, 1 GB RAM.
Full table: [`docs/AUDIT.md`](docs/AUDIT.md). Test evidence: [`docs/TEST_REPORT.md`](docs/TEST_REPORT.md).

### Done and verified (ran it)
- ✅ `luminos-auth` (axum Yggdrasil, authlib-injector compatible): 9 conformance tests incl. RSA-SHA1 signature check.
- ✅ Launcher Yggdrasil client ↔ live `luminos-auth` over TCP (`yggdrasil_e2e`).
- ✅ Login-mode probe against a **real vanilla 1.21.4 server**: `online-mode=false` → OfflineOk, `true` → OnlineRequired (`tools/ci/server-login-test.sh`).
- ✅ Compat manifest resolver + hash-verified install; `preset::install_first_party` no longer installs a jar for the wrong Minecraft version.
- ✅ Servers page: favourites, login-mode badges, version fit, direct connect, invite-link copy, human online-mode message. Rendered and checked.
- ✅ Motion tokens (`motion.rs`, 4 tests) + staggered rows on Servers, honouring Reduce motion.
- ✅ 54 workspace tests pass. Java 25 / no-mappings for all 26.x confirmed from Mojang's version JSONs. Modrinth + Fabric availability confirmed for all candidate versions.

### Written but NOT run (🟡)
- Quick-join (`--quickPlayMultiplayer` / `--server`), authlib-injector `-javaagent` in a real game, Ely.by sign-in with real credentials, session refresh before launch.
- `tests.yml` matrix for 1.21.4/1.21.11/26.1.2/26.2/26.3 (never observed in CI).

### NOT done
- ❌ P0-B skins/capes/cosmetics service (design only: `docs/COSMETICS_SERVICE.md`); ❌ multi-version client build (Stonecutter); ❌ client features per version; utility wheel; ❌ headless smoke per version; ❌ Windows installer tests; ❌ code signing (owner action); ❌ LAN/host-a-world relay (evaluation in `docs/MULTIPLAYER.md`); ❌ directory UI page; ❌ `luminos://` URL handler; ❌ Microsoft sign-in wiring (needs Azure app id); ❌ motion beyond tokens + list stagger; ❌ Android (design only); ❌ recommendations list; ❌ cargo-deny run; ❌ teardown research; ❌ named skills not installed/used (see AUDIT).

### Next steps, in order
1. Run `tests.yml` on the PR; fix whatever the 26.x server jobs show.
2. Stonecutter multi-version client + `title_screen_reached.json` hook, then headless smoke matrix.
3. Wire Microsoft sign-in (Azure id), register `luminos://` handler, directory page.
4. Cosmetics service from `docs/COSMETICS_SERVICE.md`, then the skins tab rebuild.
5. Motion: launch-button morph, page transitions, animated sky with moon/clouds, pause on blur.

### Security note
The owner pasted a GitHub PAT in chat again. It was used only through one-off HTTP headers (never written to git config or files). **Revoke it** and use a fine-grained token.

## Session 5: website rebuilt (branch `feat/session-5-site-rebuild`)
Brief was the full rebuild (Rust app, client matrix, signing, cosmetics service, onboarding...). **This sandbox had no Rust,
Java, display or Windows**, so only the website could be built and checked. Nothing in `launcher/` or `client/` changed.

### Done and verified
- ✅ **Site rebuilt from scratch** in `site/` (Vite + React + Tailwind v4). Instrument Serif + Inter, bundled (no Google Fonts request).
  - Real **ordered-dither sky** (`site/src/lib/skyCore.ts`, 8x8 Bayer into a 9-colour blue palette): stars, a moon rising behind
    moonlit clouds in the hero, bright cloud bank in the closing section. Pauses off-screen, still frame under reduced motion.
  - Sections: hero, product frame, scroll-driven tour (5 real launcher renders), "what's in it" with Verified/Built status,
    Luminos Client, Modrinth gallery (credited), "what doesn't work yet", changelog, FAQ (incl. SmartScreen), download, footer;
    `#/privacy` and `#/license` pages.
  - **Download button reads the latest GitHub release** (`Luminos-Setup*.exe` asset + SHA256 asset). Loading, ready, none and
    error states are all designed. Verified live: it found v0.3.0, 4.8 MB.
- ✅ Verified in **headless Chromium** at 1440x900 and 390x844: no console errors, no horizontal overflow. Screenshots in `docs/screenshots/site/`.
- ✅ `tsc --noEmit` and `npm run build` pass. JS 73 KB gzipped, whole `dist` 1.3 MB.
- ✅ Perf work that mattered: first Lighthouse run scored **60** (TBT 1.6 s) because the sky recomputed noise per pixel per frame. Now the layers are built once in 8 ms slices, only when near the viewport, and animation is a slide of a precomputed cloud layer (about 2 ms/frame, 10 fps). Fonts are self-hosted Latin-only and preloaded. Test server must gzip, or Lighthouse overstates JS by 3x.
- ✅ Docs: `docs/research/` (Lunar features mapped, Prism notes), `docs/SKILLS.md` (what was really applied).
- ✅ Privacy page claims checked against code: grep for telemetry/analytics/sentry/posthog in `launcher/` = nothing;
  host list taken from every URL literal in `launcher/crates`.

### NOT done (so the owner isn't misled)
- ⬜ **P0 A** client version matrix + compatibility manifest + Java-per-version + headless CI: not started. The "requires >=1.21.4 <1.22 but 26.3 present" crash can still happen.
  Note: v0.3.0 release notes/site say the client is 1.21.4 only.
- ⬜ **P0 B** already fixed in session 4 (CREATE_NO_WINDOW, single instance). Not re-tested on Windows.
- ⬜ **P0 C** signing: needs owner action (see `docs/WINDOWS_SECURITY.md`). Nothing new this session. No winget manifest.
- ⬜ Cinematic onboarding, Microsoft sign-in wiring, cosmetics service + in-game skin switcher, utility wheel, instances/library rework,
  Discord RPC, Ctrl+K palette: not started. The site does not advertise any of them.
- ⬜ `cargo-deny`/`cargo-about` licence audit: no cargo here. Run it in CI before release.
- 🟡 **Lighthouse (mobile profile, local gzip server, 2 runs): performance 90 and 97, accessibility 100, best practices 100, SEO 100, CLS 0, TBT ~10 ms.** Target was 95+: met on one run, not the other (run-to-run spread). Not measured on the real GitHub Pages deploy. Desktop profile not run.
- ⬜ In-game screenshots of the client (HUD, mod menu): none exist, so the site shows none.
- ⬜ Brand redesign: the site still uses the session-4 "lumen orb". Not redesigned.
- ⬜ Teardowns of OneLauncher/OneClient, Feather, SK, TLauncher, OpenLauncher: not done.
- ⬜ History still contains `client/.gradle`/`client/build` (needs owner OK for `git filter-repo`).

### Next steps, in order
1. Client build matrix + `compat.json` read by the launcher; launch vanilla/loader-only with a clear message when no match (fixes P0 A).
2. Run `release.yml` on a tag, install on a clean Windows VM, record the result here.
3. Code signing (Azure Trusted Signing) + false-positive submission.
4. Wire Microsoft sign-in (needs Azure client id).
5. Onboarding rebuild in egui using `skyCore.ts` as the reference for the dither look (port the 40 lines to Rust).
6. Teardown research, then cosmetics service design doc (hosting cost, moderation) before any code.

### Recommendations (effort / impact)
| Idea | Effort | Impact |
|---|---|---|
| Compatibility manifest + vanilla fallback | M | Very high: removes the crash class |
| Performance-profile toggle (installs/removes the Modrinth set) | S | High |
| Public `nightly` update channel with an unstable label (Prism pattern) | S | Medium |
| Crash doctor "copy report" + "open folder" buttons | S | Medium |
| Weblate translations after a real language picker exists | M | Medium |

### Security note
The owner pasted a GitHub PAT in chat **again**. It was used only through a one-off HTTP header and never written to disk,
git config or any file. **Revoke it now** and use a fine-grained token limited to this repo.

## Session 4 — fixes, redesign, licence (branch `feat/session-4-redesign-and-fixes`, release v0.3.0)
Owner feedback: Minecraft doesn't open · terminal flickers 8-10× and app opens several times · Defender flags it · UI/site/logo/setup look vibe-coded · client has no logo · no GNU licence.
- ✅ **Root cause of "Minecraft doesn't open"** found by running the real game in the sandbox (JRE 21): Fabric profile + vanilla gave **two ASM versions** → Fabric Loader aborts ("duplicate ASM classes"). Fixed with `mojang::dedupe_libraries` (+unit test). Verified end-to-end: vanilla 1.21.4 and Fabric 1.21.4 + full 28-mod Luminos Client preset boot to graphics init (stop only because sandbox has no display). Test: `crates/luminos-core/tests/launch_smoke.rs`.
- ✅ Incompatible manual Java (e.g. 8 for 1.21) no longer accepted (`java::compatible`). More Java search paths incl. the official launcher's runtimes.
- ✅ **Console flicker**: `java -version` probes opened a console each. `sys::quiet` (CREATE_NO_WINDOW) on every child. Single-instance lock (`sys::SingleInstance`). Panic log in data dir.
- ✅ JVM flags: G1 everywhere, no AlwaysPreTouch, ZGC removed from defaults.
- 🟡 **Defender / SmartScreen**: mitigations done (manifest, static CRT, no console, provenance attestation) — **real fix is code signing**, see `docs/WINDOWS_SECURITY.md`. Owner action needed.
- ✅ **Redesign**: new identity (flat ink, hairlines, mono labels, segmented pixel progress, dithered horizon), new shell (labelled sidebar, flush title bar), new onboarding (live orb, boot log of real facts, rail stepper).
- ✅ **New logo**: the lumen orb (`brand.rs`, one source → in-app painter, exe icon, SVG, ICO, installer BMPs, favicon, `Logo.java`). **Client logo**: orb inside HUD brackets; in Mod Menu (icon) and HUD-editor header.
- ✅ **Site rebuilt** again in the new identity (live orb canvas, spec-sheet sections, real renders, Modrinth art, honest Trust section).
- ✅ **Licence**: GPL removed → proprietary all-rights-reserved (`LICENSE`, `client/LICENSE`, Cargo/fabric metadata, `THIRD_PARTY_NOTICES.md`).
- ✅ Repo hygiene: untracked `client/build` + `client/.gradle` (they were committed; the loom-cache holds Mojang's merged jar).
- ⬜ **History still contains those files** — run `git filter-repo --path client/.gradle --path client/build --invert-paths` and force-push (needs owner OK; destructive).
- ⬜ Not verified: running the new Windows installer on real Windows; the Java client edit (`Logo.java`, HUD header) compiles only in CI (`client-v0.2.0` tag).
- ⬜ Next top 3: (1) owner runs v0.3.0 on Windows and reports; (2) code signing; (3) Microsoft sign-in + launcher self-update.

### Security note
A GitHub PAT was pasted in chat again. Used only via one-off headers. **Revoke it now** (Settings → Developer settings) and use a fine-grained token.

## Session 3 — brand, installer, website, Home hero
Branch `feat/session-3-brand-installer-site`.
Owner feedback: "app and site look AI slop", release only showed a `.jar`, wants a real `Setup.exe`, a redesigned logo, real Minecraft imagery, README/continuity updated.
- ✅ **New logo**: pixel-built "L" whose foot dissolves into ordered dither + a spark pixel on a deep-blue tile. Single source grid in `tools/make_brand.py` (SVG, PNG, multi-size ICO, installer bitmaps) mirrored in `widgets::logo_mark` (Rust painter). Old isometric cube removed.
- ✅ **Home hero**: greeting + one-click *Continue* (last-played instance) + real Modrinth art that dissolves into the panel via a Bayer dither edge (`pages/home.rs::hero`).
- ✅ Window/taskbar icon (`main.rs`) and `.exe` icon + version info (`build.rs` via `winresource`, Windows only).
- ✅ `luminos-shots` now pulls **live Modrinth content** (icons + gallery art) when online, so screenshots show what users see; falls back to the offline demo data.
- 🟡 **Windows installer**: `installer/luminos.iss` (Inno Setup, per-user, no admin, dithered wizard art) built by `.github/workflows/release.yml` on `windows-latest` → `Luminos-Setup.exe`, `Luminos-Portable.exe`, `SHA256SUMS.txt` (+ Linux tarball). **Compiled on Linux only locally; the Windows build is verified by CI** (see status below).
- ✅ **Website rebuilt** (`site/`, Vite+React+Tailwind, replaces Next.js): animated dither hero, real Minecraft gallery (Modrinth galleries, credited, resized to ~100 KB JPEGs), bento features, client section, tabbed real screenshots, honest roadmap, live "latest release" lookup. Could not be viewed in a browser in the sandbox (Chromium missing libs) — **eyeball it after deploy**.
- ✅ README, `docs/RELEASE_NOTES.md`, `docs/RESEARCH.md` (naming + 12 recommendations) rewritten.
- ⬜ Not done this session: Microsoft sign-in wiring, in-game test of HUD mod, Forge/NeoForge, launcher self-update, custom cosmetics.
- ⬜ Next-session top 3: (1) run the installer on a real Windows machine and fix anything that breaks; (2) launch vanilla + Fabric + Luminos Client for real; (3) wire Microsoft sign-in.

## Session 2 — client mod, power features, repo hygiene
Branch `feat/session-2-client-and-core` → PR. Owner's source zip imported, **renamed Cobalt → Luminos**, zip deleted.
- ✅ Workspace builds on rustc 1.100 (fonts were missing from the zip → re-fetched Inter/JetBrains Mono, both OFL). 21 core unit tests pass. Release binary 11.6 MB.
- ✅ **Server hub** (`servers.rs` + Servers page): from-scratch Server List Ping; **verified live** against mc.hypixel.net.
- ✅ **World backups** (`backup.rs` + Worlds tab): zip/list/prune/restore, traversal-safe, unit-tested round trip.
- ✅ **Crash doctor** (`crash.rs` + Logs tab): OOM, wrong Java, missing dependency, mixin owner, GPU driver; 5 unit tests. One-click "Give 6 GB".
- ✅ **Smart JVM flags** (`jvmflags.rs`): ZGC on Java 21+, Aikar G1 on ≤17; empty setting = auto; legacy default auto-upgrades.
- 🟡 **Microsoft sign-in** (`msauth.rs`): device-code → XBL → XSTS → Minecraft services written; pure parts unit-tested. **Not wired into UI/launch, never run with a real account.** Needs an Azure client id (`LUMINOS_MS_CLIENT_ID`).
- ✅(compiled) 🟡(not run in-game) **Luminos Client mod** (`client/`, Fabric, MC 1.21.4, Mojang mappings, Loom): Armor HUD, Keystrokes, CPS (GLFW callback chaining, no mixins), FPS, coordinates, potion HUD, toggle sprint, zoom, drag-and-drop **HUD editor** (Right Shift or Mod Menu → Configure). `./gradlew build` succeeds; **never launched in a real game** — first thing to verify.
- ✅ (verified live against release `client-v0.1.0`) Launcher installs the first-party jar from GitHub Releases (`client-v*` tags) and skips third-party Armor HUD / Status Effect Bars when it works (`preset::install_first_party`).
- ✅ CI: `client.yml` builds the mod and publishes the jar on `client-v*` tags.
- ✅ Site updated (new screens, features, roadmap); GitHub Pages enabled (workflow build). Repo description/topics/homepage set.
- ✅ `docs/SKILLS.md`: skills directory + how agents must use them. `AGENTS.md` extended.
- ⬜ In-game screenshot/GIF of the HUD editor (no GPU in sandbox) — capture on desktop and add to `docs/`.

### Security note
The owner pasted a GitHub PAT into chat. It was used only via a one-off HTTP header (never stored in git config or files). **Revoke it** and use a fine-grained token / `gh auth login` next time.

## Session 1 — foundation
### Engine (`luminos-core`)
- ✅ Settings, accounts (offline UUID matches vanilla `OfflinePlayer:` algorithm — unit-tested)
- ✅ Instances: create / list / duplicate / delete / worlds
- ✅ Mojang version manifest (cached, offline fallback), version JSON parsing, library rules, natives, maven paths (unit-tested)
- ✅ Fabric + Quilt profile merge (`resolve()` verified live against meta.fabricmc.net for the latest MC)
- ✅ Parallel downloader with size/SHA-1 skip + verify + retry
- ✅ Modrinth: search, project, versions, hash identify, bulk update check (`version_files/update`)
- ✅ All 30 slugs of the Luminos Client bundle verified to exist on Modrinth (live test)
- ✅ News feed (Mojang patch notes) parsed live
- 🟡 Launch pipeline (`prepare` → `build_command` → `spawn` → playtime record): written carefully, compiles, **never run against a real JVM/display in the sandbox**. First thing to verify on a desktop.
- 🟡 Java auto-detect + Temurin runtime download (Adoptium API) — compiles, untested
- 🟡 Content manager: install + required dependencies, toggle (`.disabled`), remove, **unlink**, **identify untracked jars by hash**, **update all** — compiles, hash-update endpoint verified in API shape only
- 🟡 `.mrpack` modpack import (index parse, overrides, loader detection)
- 🟡 Auto-update-on-launch (setting `auto_update_content`)
- 🟡 Skin → CustomSkinLoader hand-off (copies chosen skin into `CustomSkinLoader/LocalSkin/skins/<name>.png` at launch)
### UI (`luminos-app`)
- ✅ Theme (Inter + JetBrains Mono, 6 blue accents), animated **Bayer-dither backdrop**, vector icon set, widget kit
- ✅ **Animated setup wizard**: welcome (logo reveal, letter stagger, typewriter), profile, performance (Java scan + RAM), client choice, install progress
- ✅ Home (quick play, featured packs, recent, weekly playtime chart, news panel, tips)
- ✅ Library, Create-instance dialog, Instance page (content list with toggles / update / unlink / delete, worlds, logs, settings)
- ✅ Discover (Modrinth, filters, install into chosen instance, modpack install)
- ✅ Skins (library, fetch by username from Minotar / MC-Heads, **64×64 pixel studio** with pencil/eraser/fill/picker/undo, front+back 3D-style preview, slim arms)
- ✅ Playtime page, Settings, account switcher, toasts, launch progress panel, custom title bar + resize edges
- ✅ `luminos-shots`: software-rasterises the real egui output to PNG → 15 screens in `docs/screenshots/`
### Site / infra
- ✅ Next.js marketing site with canvas dither background, gallery, roadmap (static-export ready for GitHub Pages)
- ✅ CI + Pages workflows
- ⬜ Git remote: **no repo URL was provided**, so nothing has been pushed. Commit is local only.

### Known limitations (be honest in release notes)
- Forge / NeoForge cannot launch yet (chips show "soon"); Fabric, Quilt, Vanilla do.
- No Microsoft login yet → offline accounts only. Skins reach other players only via server-side skin plugins; locally via CustomSkinLoader.
- Pre-1.6 "virtual/legacy" asset layouts are not mapped (modern versions fine).
- The **Luminos Client** is currently a *bundle of existing open-source Fabric mods*. A custom in-house client mod (own HUD modules + customisable mod menu) is not written yet — see Next Steps.
- Release binary ≈ 11 MB (≈ 0.8 MB of that is embedded fonts). Idle CPU is near zero when "Reduce motion" is on.
- Window is custom-decorated (`with_decorations(false)`); verify drag/resize/maximise on Windows, macOS and Wayland.

## Next steps (priority order, as of session 2)
> Done in session 2: items about the client mod skeleton, world backups, server hub, crash analyser (see above). Remaining list below is still valid.

1. **Run on real desktops** (Win/macOS/Linux): launch vanilla + Fabric, fix whatever breaks. Add `cargo test` for `build_command` against a recorded 1.21 version JSON fixture.
2. **Microsoft / Xbox auth** (device-code flow → XBL → XSTS → Minecraft services), token refresh in OS keychain; skin upload through Minecraft services.
3. **Forge & NeoForge** installers (run installer headless / process `install_profile.json`).
4. **Luminos Client mod** (Java/Kotlin Fabric mod, separate repo or `client/` dir): armour HUD, keystrokes, CPS, potion HUD, coordinates, zoom, toggle sprint, freelook, FPS/ping; YACL-based **customisable HUD editor** (drag modules) opened via Mod Menu. Ship through the launcher like any other mod.
5. Auto-update **the launcher itself** (GitHub releases + signature check), installers via `cargo-packager`.
6. CurseForge source (needs API key from the user), Modrinth collections, modpack **export** (.mrpack).
7. Worlds: backup / restore, per-world launch (`--quickPlayMultiplayer`), server list with ping + one-click join.
8. Gallery tab (screenshots) and Files tab per instance, crash-log analyser (parse `hs_err`/`crash-reports`).
9. Discord Rich Presence, system-tray, controller-friendly mode, i18n (fluent), accessibility pass (contrast, scale).
10. Replace per-frame `Painter` icon drawing with cached meshes if profiling shows cost.

## Decisions log
- **egui/eframe 0.37 (glow)** over Tauri/Iced: smallest dependency surface, pure Rust, trivially renders headless for screenshots.
- **ureq (blocking) + threads** over reqwest/tokio: less code, smaller binary; the UI talks to workers through an mpsc channel (`Bg`).
- **Rect-splitting layout** instead of egui panels → insulated from panel API churn.
- Brand = blue family only. Accent choices are all blue-ish by design.
- Not copying code from GPL launchers (OneLauncher, SKLauncher, Legacy Launcher); only studying their feature sets and UX.

## How to build / run / render
```bash
cd launcher
cargo run -p luminos-app --release                         # the launcher
# client mod: cd client && ./gradlew build   (needs JDK 21)
cargo test -p luminos-core                                 # unit tests
cargo test -p luminos-core --test live -- --ignored --test-threads=1   # live API smoke tests
cargo run -p luminos-app --release --bin luminos-shots -- ../docs/screenshots   # re-render screenshots
```
Linux build deps for the windowing stack are loaded dynamically (X11/Wayland); no `-dev` packages are required to compile.

## Session 12: client 0.4.0, sync, real covers (branch `feat/session-12-premium-app-and-client`, PR #12)
Handover: `docs/START_HERE.md` (VERIFIED / UNVERIFIED / NOT DONE). Teardown: `docs/research/ONECLIENT_TEARDOWN.md`. Critique log: `docs/design/rounds/CRITIQUE.md`.
- Built: quick panel (Right Ctrl, Right Shift = search), Luminos title screen, 8 new HUD modules, snapping editor, profiles, compliance mode, `sync.rs`, signing step + `docs/SIGNING.md`.
- Fixed: CI capture (Xauthority), title/panel layout bugs found from real captures.
- Lesson: llvmpipe frames lag the game by seconds; hold the scene and wait before `import`.

## Session 13: client foundation (PR #13, no release)
Handover: `docs/START_HERE.md`. Evidence: `docs/client-shots/README.md` (feature table, manual tests, anti-slop result).
- Built: `client/.../core/` (ShareCode, ModuleSearch, CrashAssistant, LogTail, Waypoint, ColorblindPalette, FrameStats, BenchReport) with `client/tests/CoreTests.java` (106 assertions, run in `client.yml`); panel search ranking, favourites, right-click menu, Move up/down, share-code rows, Waypoints tab, Support tab, colour-blind row; `ToolModules` (PerfOverlay, WaypointsHud), `WaypointStore`; smoke tour captures the new screens.
- Verified: CI builds on 26.3 and 1.21.11; smoke passes; screenshots viewed and three defects fixed from them.
- Not verified: everything listed under COMPILED in START_HERE. Not built: most of the brief (see START_HERE).
- Gotcha: put dependency-free tests in `client/tests`, not `client/src/test`, or Gradle's `:test` fails the 1.21.x build (no framework).

## Session 2.3.0 (see CHANGELOG)
- Hero restored, HD 3D capes, 16 rule-built skins, streaming updater with re-run, LuminosClient.exe wrapper, title-screen cosmetics. Verified: `node scripts/verify-v2.3.mjs`, `cargo test -p luminos-core update::`, `./gradlew build` (JDK 25), Playwright shots. NOT verified: a real Windows update, a real game launch, in-game cape render.

## Session 4.5.0 release repair (this session)
- Why 4.4.0 / 4.5.0 never published: (1) `## 4.5.0` in CHANGELOG lacked `### English` / `### Español` (same mistake as 4.2.0) so `release-notes.mjs` exited 1; (2) `client26/gradle.properties` was still 4.4.0, so the 26.x jar was named 4.4.0; (3) the agent end-to-end smoke step waits for the log line `[luminos] title-screen reached`, which only fired for vanilla `TitleScreen`. Since 4.4.0 the first screen is `LuminosMainMenuScreen`, so the marker never fired and the harness timed out (420 s). Fixed in `LuminosClient` (marker also fires for `LuminosMainMenuScreen`, matched by simple name because the shared source set also builds the 26.x client).
- Launcher renders re-done for 4.5 with `app/tools/rounds-v45.mjs` (1280x800 @2x). Defects found by looking: clipped hero headline (fixed height), stale `v0.6.0` in the title bar (`SEED.version`), dock text truncated, and the Home version picker was clipped by the hero's `overflow-hidden` so it could not be used (art is now clipped on its own layer; pickers open downward).
- Site: `InsideV45` now has 6 tabs; `app/tools/site-showcase-v45.mjs` fails on any broken image. `scripts/verify-v4.5-rounds.mjs` checks round hashes differ and site renders equal round 3.
- Honest limits: the three `mc-*` PNGs are the earlier headless Java2D renders from the client test suite (not regenerated here, no JDK in this session, not game captures). Launcher PNGs are browser renders of the web UI, not the packaged Tauri window. Nothing was run on real Windows or inside a real Minecraft window. The client targets MC 1.21.11, not 1.21.4; the launcher's version list is a launch choice, the Luminos Client jar loads on 1.21.11 only.

## v5 part 1 - OneConfig-style in-game client (branch feat/v5-part1-oneconfig-client-overhaul)
- New `dev.luminos.client.ui` package (shared): `LuminosUiScaler` (virtual 1920x1080), `LuminosDrawPrimitives`, `UiTheme`, `LuminosModuleRegistry` (42 modules), `OneConfigPanel`, `StartupMenu`, `HudLayout`, `HudStudio`. The legacy screens are thin shells over them; `Hud.drawAll` now draws through `HudLayout`.
- Build: Loom's legacy Mixin AP is on (`useLegacyMixinAp`, `defaultRefmapName = luminos.refmap.json`), so the remapped jar carries a refmap with class_*/method_* names. Needs JDK 25 to run Gradle (Loom 1.19); bytecode target stays 21.
- Tests: `./gradlew test -Pround=N -PrendersDir=<dir>` writes six 1920x1080 renders (Java2D, stand-in world). NOT verified in a live Minecraft: Screen subclasses and Mixins are only source/registration-checked.
- 24 of 42 modules drive an existing engine feature; the other 18, and all colour/mode/keybind settings, persist to config only until an engine hook exists. Reach/Combo/Speedometer/Scoreboard are studio-preview widgets, never drawn into the game.

## Session v5.8.0
- v5.7.0 never changed the in-game UI; its 09/10 screenshots were stale renders of the retired MainMenuView/ModPanelView. Fixed: StartupMenu + ModMenuPanel redesigned, renders come from ClientScreenRenderAndInputTest (gradle test -PrendersDir).
- Verified here (Linux): gradle clean build test (8 tests), cargo test -p luminos-core -p luminos-auth, e2e_real_jvm_boot (Fabric 1.21.11, real JVM), app build + tests, site build, verify-zero-slop. NOT run: Windows desktop, Tauri bundle, NSIS installer, live Microsoft/Ely.by sign-in, a real in-game screenshot.
- Gaps vs the brief: no 64-module / 30-bundle / 10-subsystem engine exists (real: 42 / 27 / engine toggles); no literal ambientLight 1.85 (rigs: studio 2.6, moonlit 1.7, daylight 1.8); subtitle drops "Next-Gen" (zero-slop gate); client26 (26.x) keeps the older screens.

## Session v5.9.0
- **Release that cannot ship without an installer.** `release.yml`: the NSIS bundle is copied to `Luminos-Setup.exe`, `Luminos_<ver>_x64-setup.exe` and `Luminos-Setup-latest.exe`, the WiX MSI to `Luminos_<ver>_x64_en-US.msi`, `--bundles nsis,msi`; a step aborts when the installer is under 5 MB; `scripts/gen-latest-json.mjs` writes `latest.json` from the files that were really staged (with their SHA-256), and `gen-release-json.mjs` learned the `versioned`/`latest`/`msi` keys. v5.8.0's `publish` job died in "Gather, checksum, notes, compat, manifests" because its CHANGELOG section had no `### English` / `### Español`; 5.9.0 has both.
- **Profiles** (`luminos_core::profiles`, `app/src-tauri/src/profiles.rs`, `app/src/screens/Profiles.tsx`, `app/src/state/profiles.ts`): four built-ins, 2–16 GB in 512 MB steps, JVM presets (`jvmflags.rs`), client modules, Modrinth mods, clone/export/import/open-folder, active profile on the Home pill, the Launch bar popover and `Ctrl+K`. `launch_instance` takes `profileId`, stamps the instance's heap and flags, and records `instance_id`/`last_played`.
- **Crash Doctor** (`crash.rs` Fix/Action, `repair.rs`, `app/src-tauri/src/diagnostics.rs`, `app/src/components/CrashDoctor.tsx`): isolate a mod into `mods-disabled/`, switch Java, raise the heap one step, re-verify libraries/assets, install a dependency. Card on Home under the launch bar and in the Live Console drawer.
- **Servers** (`servers.rs` showcase/pin/ping_many, `quickplay::join_args`, `app/src-tauri/src/servers.rs`, `app/src/screens/Servers.tsx`, `app/src/state/servers.ts`): real TCP SLP, pins, and `--quickPlayMultiplayer` vs `--server/--port`. The old `servers-cache.json` fallback is no longer used for the strip: an unpinged row says "not checked" instead of printing an old player count.
- Verified here (Linux, no Rust toolchain available — `static.rust-lang.org` is unreachable from this sandbox): `npm --prefix app test` (bindings test now scans every `.ts/.tsx` and every `src-tauri/src/*.rs`), `npm --prefix app run build`, `npm --prefix site run build`, `scripts/verify-zero-slop.mjs` (0 violations), `scripts/audit-ipc.mjs` (89 handlers, 0 missing), `release-notes.mjs v5.9.0`, `gen-latest-json.mjs` + `gen-release-json.mjs` against a fake release dir, and three render rounds in `artifacts/renders/round{1,2,3}` (12 views each, every file distinct within a round; round 3 copied to `docs/screenshots/v5.9/` and `site/public/screenshots/v5.9/`).
- **Divergence from main, recorded deliberately:** `main` shipped a *different* 5.9.0 first (`89309d5` via PR #31, merged 2026-12-01T03:45Z, tagged `v5.9.0`, release published with `Luminos-Setup.exe` 9.2 MB and the MSI 11 MB). This branch was cut from `2a487b6` before that and implemented the same theme deeper in Rust (`app/src-tauri/src/{profiles,servers,diagnostics}.rs`, `crash.rs`, `repair.rs`, `quickplay.rs`). It is therefore a second implementation, not an increment: PR #32 carries it as CONFLICTING (23 files) and open, on purpose, so the choice between "rebase as 5.10.0" and "supersede v5.9.0" is made in review rather than silently. Snapshot tag: `arena/v59-full-attempt`.
- **Second pass on the visuals (this session, after the PR was opened):** the version menu was rebuilt as two panes (versions | setup) because a 300px footer under a long list could not fit a 900px window; rows lost their "Ready" pill (a browser cannot know a build's Java); the server strip behind an open menu now steps back instead of competing; the log in the crash state became opaque so the artwork no longer shows through the text; the Servers page gained a Quick Play column and per-server tiles instead of a bare table. `quickPlayCapable()` treats 26.x as newer than 1.21.11 (plain string or number comparison gets both the 2026 line and 1.8.9 wrong).
- **CI actually runs on this branch now.** `ci.yml`, `tauri.yml` and `tests.yml` were filtered to `main`/`feat/**`, so an `arena/**` pull request produced no compile result at all; they now include `arena/**`. The first run compiled the engine and the Tauri crate: **they build, and the tests fail** — `cargo test`/clippy exit 101. The exact message is still unknown here because job logs and artifacts are served from a blob host this sandbox cannot reach (curl: SSL_ERROR_SYSCALL); `ci.yml` now posts failing steps and the clippy/test text as a PR comment, which is readable through the API.
- 🟡 NOT verified: every Rust change (`cargo test --workspace`, `npx tauri build`) — the sandbox has no compiler and no network to install one; the Windows job on the tag is the first real compile. In-game views 09/10 are the unchanged v5.8 renders (the client was deliberately not touched).
