# AGENTS.md — rules for AI agents working on Luminos Launcher

You are continuing a multi-session project. **Before doing anything: read `CONTINUITY.md`.**
**Before finishing: update `CONTINUITY.md`, regenerate screenshots if the UI changed, commit.**

## Non-negotiables
1. **The engine is Rust (`luminos-core`); the Windows UI is Tauri 2 + React/TypeScript in `app/`** (since 0.6.0, so the web design skills apply). Tauri's webview is the only webview allowed; no Electron. The old egui UI in `launcher/crates/luminos-app` is no longer shipped and is kept only until the Tauri app has been exercised end to end on Windows.
2. **Stay light.** New dependency? Justify it in the PR. Prefer `std`. Check `cargo build --release` size; don't regress past ~12 MB without a reason.
3. **Never block the UI thread.** Network/disk/process work goes in a thread and reports through `Bg::send(Msg::…)`.
4. **Honesty over hype.** Mark anything not run on real hardware as 🟡 in CONTINUITY. Never claim a feature works if it was only compiled.
5. **Commit and push often** (small commits, imperative messages). Never commit tokens or secrets. If a user pastes a token in chat, tell them to revoke it and use a scoped fine-grained token / `gh auth login` instead.
6. **Legal/safety line:** Luminos supports offline accounts (a normal, lawful launcher feature) and Microsoft login (5.7.0 embeds the Minecraft Launcher's public client id `00000000402b5328` as the default on the owner's instruction; see docs/MICROSOFT_AUTH.md for the risk, override with `LUMINOS_MS_CLIENT_ID`). It never bundles or redistributes Mojang assets or game jars — everything is downloaded from Mojang's official endpoints at runtime. Don't add anything that bypasses server authentication or license checks.
7. Don't copy GPL code from other launchers. Study features, write original code. Luminos itself is proprietary (see LICENSE) — never add GPL/AGPL dependencies or paste code from such projects.

## Architecture rules
- `luminos-core` has **no UI types**. `luminos-app` has **no business logic** beyond glue.
- Errors: `anyhow::Result` with `.context(..)` in the engine; surface `format!("{e:#}")` to the user via toasts. No `unwrap()` outside tests (except mutex locks).
- All paths come from `paths.rs` (respect `LUMINOS_HOME`). All persistence goes through `store::{read_json, write_json}` (atomic writes).
- Every page is `pub fn ui(app: &mut App, ui: &mut Ui)` in `pages/`. Shared widgets live in `widgets.rs`; icons in `icons.rs` (vector, no assets).
- Adding a screen? Add it to `demo.rs` data **and** to `bin/shots.rs`, re-render, view the PNG.
- Every new core function gets a unit test, or a `#[ignore]` live test in `crates/luminos-core/tests/live.rs`.
- Before committing: `cargo fmt`, `cargo clippy --workspace -- -D warnings` (fix or justify), `cargo test --workspace`.

## Design system (Luminos)
- Theme: deep navy surfaces (`theme::BG0..BG3`), **blue accent family**, ordered **Bayer dither** backdrop (`dither.rs`), generous 14–18px radii, 1px `LINE` strokes, Inter (UI) + JetBrains Mono (numbers/paths).
- Motion: 120–220 ms eases (`animate_bool_with_time`), page fade+rise 220 ms, wizard transitions 550 ms. **Always honour `settings.reduce_motion`.**
- Hit targets ≥ 32 px; every icon-only button has a tooltip; hover + pressed + disabled states on every control; never rely on colour alone (pair with icon/text).
- Keep content width readable; cards over walls of text; empty states always explain the next action.
- Reference screenshots (SKLauncher home/instance/discover) informed layout: left icon rail, content column, right info panel, quick-play strip, tabbed instance page. Don't clone their branding.

## Skills to load (from skill directories)
Install with `npx skills add <repo> --skill <name>` when the agent runtime supports it; otherwise read the linked `SKILL.md` and follow it.
| Purpose | Skill | Source |
|---|---|---|
| Visual taste, spacing, motion rules | `design-taste-frontend` (+ `minimalist-ui`, `high-end-visual-design`, `redesign-existing-projects`) | https://github.com/Leonxlnx/taste-skill |
| UI/UX decisions, palettes, a11y, interaction | `ui-ux-pro-max` | https://github.com/nextlevelbuilder/ui-ux-pro-max-skill |
| Idiomatic production Rust (API guidelines, errors, ownership, clippy, unsafe) | `rust-best-practices` | https://github.com/massimodeluisa/rust-best-practices-skill (also Apollo's handbook variant: https://github.com/apollographql/skills) |
| Directory to discover more skills | skills.sh, skills.lc, https://open-design.ai/skills/#catalog | — |
Use **one** main style engine per task (taste-skill *or* ui-ux-pro-max) for the site; for the egui app, apply their principles by hand (the skills target web stacks).
Reverse-engineering/research tasks: study public behaviour and docs (Mojang launcher meta, Modrinth API docs, Fabric meta) — never decompile proprietary launcher binaries.

## Useful endpoints (verified live in session 1)
- Mojang manifest: `https://piston-meta.mojang.com/mc/game/version_manifest_v2.json`
- Patch notes feed: `https://launchercontent.mojang.com/v2/javaPatchNotes.json`
- Fabric meta: `https://meta.fabricmc.net/v2/versions/loader/{mc}` · Quilt: `https://meta.quiltmc.org/v3/versions/loader/{mc}`
- Modrinth v2: `/search`, `/project/{id}/version`, `POST /version_files`, `POST /version_files/update` (UA header required)
- Adoptium: `https://api.adoptium.net/v3/binary/latest/{major}/ga/{os}/{arch}/jre/hotspot/normal/eclipse`
- Skins: `https://minotar.net/skin/{name}`, `https://mc-heads.net/skin/{name}`

## Session checklist
- [ ] Read CONTINUITY.md  - [ ] Plan ≤ 10 bullet tasks  - [ ] Implement  - [ ] Tests  - [ ] Re-render screenshots
- [ ] Update CONTINUITY.md (status, limitations, next steps)  - [ ] Commit + push  - [ ] PR with screenshots

## Skills to load (see `docs/SKILLS.md` for install commands and when to use each)
- **UI/UX:** `frontend-design` (commit to a direction before markup), `design-taste-frontend` (anti-slop for the marketing site), `ui-ux-pro-max` (palette/type/pattern lookup), `web-design-guidelines` (pre-ship audit of `src/`), `impeccable` (final polish pass).
- **Rust:** a Rust best-practices skill (ownership, errors, API design, async, perf, clippy). Our rules above win on conflict (no `unwrap`, blocking work off the UI thread).
- Use **one creator + one reviewer** skill per task; do not stack overlapping ones.
- Give yourself eyes: render with `luminos-shots` and *look at the PNGs* before claiming a UI change works.

## Client mod rules (`client/`)
- Java 21, Fabric, Mojang mappings, client-only. No mixins unless unavoidable (prefer Fabric API events / GLFW hooks) — fewer breakages across MC versions.
- Every HUD module = one class in `Modules.java` registered in `Modules.ALL`, drawing at (0,0); the host handles position/scale/enable. Add sample data for `preview` mode.
- Never claim "works in game" until someone launched it; note it 🟡 in CONTINUITY.
- Release: push tag `client-vX.Y.Z`; CI attaches the jar; the launcher picks the newest `client-v*` release.


## Rules added in session 4 (hard-won)
- **Never spawn a child process without `luminos_core::sys::quiet(&mut cmd)`** — on Windows a GUI app otherwise flashes a console per child.
- **Never commit build output** (`client/build`, `client/.gradle`, `launcher/target`, `site/dist`). `client/.gradle/loom-cache` contains Mojang's jar — redistributing it is not allowed.
- **Launch changes must pass the smoke test** with real Java for vanilla *and* Fabric *and* the full preset (`launch_smoke.rs`, see README). Unit tests alone missed the duplicate-ASM bug.
- **Brand assets come from one place**: edit `brand.rs`, run `luminos-brand`; don't hand-edit SVG/ICO/BMP/`Logo.java`.
- **Design language**: flat ink panels, 1px hairlines, 2–6 px radii, mono uppercase micro-labels, Bayer dither used as *texture at edges* (never full-screen noise, no glow rings, no gradient buttons, no pill chips, no emoji). Look at `docs/screenshots` after any UI change (`luminos-shots`) and fix what looks generic.
- Never put tokens in files or git config; push with a one-off auth header.

## Skills used per task (session 6, honest)
| Task | Skills actually applied |
|---|---|
| Servers page | Manual anti-slop pass on the real render (found and fixed a badge/button collision). The named skills (taste-skill, ui-ux-pro-max, UI Hall) were **not** installed: no skill runtime here. |
| Motion | Tokens from the brief encoded in `motion.rs`; Reanimate not used. |
| Auth / probe / compat | Protocol and API docs only (authlib-injector Yggdrasil spec, Mojang manifest, Modrinth API); verified against a real server. |
Rule: never write "verified" in docs unless a command was run and its output is in `docs/TEST_REPORT.md`.


## Rules added in session 8 (owner directives; details in `.agents/context/OWNER_CONTEXT.md`, read it)
- Order of work: research -> plan -> execute -> verify -> review. Load the matching skill from `.agents/skills/` before every task and name it in the commit.
- Reference projects (OneLauncher, OneClient, Polyfrost mods) are GPL-3.0: study behaviour, never copy code. Feature target is OneClient parity, then better. Cosmetics must be new, original, free, Luminos-branded.
- A built-in, toggleable, optimised Resourcify-style pack browser is a client requirement.
- Releases: Windows tag `vX.Y.Z` (release.yml), Android tag `android-vX.Y.Z` (android.yml), client tag `client-vX.Y.Z`. After tagging, download the release assets and compare SHA-256 against the published checksum file before saying it shipped.
- A GitHub PAT pasted in chat is used only through a one-off `http.extraHeader`; tell the owner to revoke it. Never write it to a file, remote URL or git config.
- `scripts/gate.sh` checks every workflow on the exact HEAD commit, not just the newest run on the branch name.


## Rules added in session 9 (owner directives)
- Read `.agents/context/REFERENCES.md` and `docs/PLAN_SESSIONS.md` first. Sessions 10-14 are planned there; follow the plan unless evidence says otherwise.
- Launcher and client are **one product**: anything the in-game menu can change must also be editable in the launcher Client page, from the same file.
- Skin truth: a launcher can only guarantee *your own* view of an offline skin. Say where others will and will not see it (`docs/research/offline-skins-and-multiplayer.md`). Never write that a skin "works in game" until a running game showed it.
- UI work: load taste-skill + ui-ux-pro-max, render with `luminos-shots`, and LOOK at the PNGs before committing. Screens use real shipped assets; demo data stays in `demo.rs`.
- Cosmetics are original: generate them from code (`tools/make_skins.py`), never trace third-party art or copy store assets.
- The sandbox's file tools only reach the project root; to edit the repo, symlink it into the root and remove the link at the end.
