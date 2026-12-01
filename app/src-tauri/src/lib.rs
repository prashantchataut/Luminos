//! Luminos desktop shell: a thin Tauri 2 layer over `luminos-core`, which stays the engine.
//! Every command is async and runs engine work on a blocking thread so the window never stalls.
use luminos_core::{
    accounts::{Account, AccountKind, AccountStore},
    config::Settings,
    content, cosmetics,
    download::Progress,
    instances::{self, Loader},
    launch, modrinth, namecheck, playtime, preset, servers, storage, update,
};
mod discord;
mod engine;
mod game;
mod launch_watch;
use serde_json::{json, Value};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};
use tauri::{AppHandle, Emitter, Manager};

type R<T> = Result<T, String>;

fn err<E: std::fmt::Display>(e: E) -> String {
    format!("{e:#}")
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> R<T> + Send + 'static) -> R<T> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(err)?
}

fn b64(data: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(data.len() * 4 / 3 + 4);
    for c in data.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        out.push(T[(n >> 18) as usize & 63] as char);
        out.push(T[(n >> 12) as usize & 63] as char);
        out.push(if c.len() > 1 { T[(n >> 6) as usize & 63] as char } else { '=' });
        out.push(if c.len() > 2 { T[n as usize & 63] as char } else { '=' });
    }
    out
}

#[tauri::command(rename_all = "camelCase")]
async fn bootstrap() -> R<Value> {
    blocking(|| {
        let store = AccountStore::load();
        let account = store.active().map(|a| {
            json!({ "username": a.username, "uuid": a.uuid, "kind": a.kind.label(), "cape": a.cape_id, "skin": a.skin_id })
        });
        Ok(json!({
            "version": luminos_core::VERSION,
            "settings": Settings::load(),
            "account": account,
            "instances": instances::list(),
            "playtime_total": playtime::total(&playtime::load()),
        }))
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
async fn set_setting(key: String, value: Value) -> R<()> {
    blocking(move || {
        let mut v = serde_json::to_value(Settings::load()).map_err(err)?;
        v[key] = value;
        let s: Settings = serde_json::from_value(v).map_err(err)?;
        s.save();
        Ok(())
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
async fn name_check(name: String) -> R<Value> {
    blocking(move || {
        if let Err(reason) = namecheck::check_format(&name) {
            return Ok(json!({ "status": "invalid", "reason": reason }));
        }
        Ok(match namecheck::lookup(&name) {
            Ok(namecheck::NameStatus::Premium(id)) => json!({ "status": "premium", "id": id }),
            Ok(namecheck::NameStatus::Free) => json!({ "status": "free" }),
            Ok(_) => json!({ "status": "invalid", "reason": "That name is not allowed." }),
            Err(e) => json!({ "status": "unknown", "reason": err(e) }),
        })
    })
    .await
}

const NO_MS_ID: &str = "Microsoft sign-in needs an Azure application (client) id. Paste yours under Accounts > Microsoft > Application ID (a free, two-minute registration at portal.azure.com), or play right now with an offline name.";

/// Step 1 of Microsoft sign-in: ask Microsoft for a device code the player types at microsoft.com/link.
#[tauri::command(rename_all = "camelCase")]
async fn ms_device_begin() -> R<Value> {
    blocking(|| {
        let id = luminos_core::msauth::client_id().ok_or_else(|| NO_MS_ID.to_string())?;
        let dc = luminos_core::msauth::begin(&id).map_err(err)?;
        Ok(json!({
            "user_code": dc.user_code,
            "device_code": dc.device_code,
            "verification_uri": dc.verification_uri,
            "expires_in": dc.expires_in,
            "interval": dc.interval,
        }))
    })
    .await
}

/// Poll Microsoft until the player approves, then run the Xbox, XSTS and Minecraft chain, store the
/// tokens in the OS secure store and make the account active. Blocking: call from a worker thread.
fn finish_microsoft_login(device_code: String, expires_in: u64, interval: u64) -> R<Value> {
    let id = luminos_core::msauth::client_id().ok_or_else(|| NO_MS_ID.to_string())?;
    let dc = luminos_core::msauth::DeviceCode {
        user_code: String::new(),
        device_code,
        verification_uri: String::new(),
        expires_in,
        interval,
    };
    let (access, refresh) = luminos_core::msauth::wait_for_approval(&id, &dc, &|| false).map_err(err)?;
    let session = luminos_core::msauth::minecraft_login(&access, &refresh).map_err(err)?;
    save_ms_session(&session)
}

/// Remember a Microsoft session (refresh token in the OS secure store, account active, setup done).
fn save_ms_session(session: &luminos_core::msauth::Session) -> R<Value> {
    luminos_core::msauth::remember(session).map_err(err)?;
    let acc = Account {
        username: session.username.clone(),
        uuid: session.uuid.clone(),
        kind: luminos_core::accounts::AccountKind::Microsoft,
        skin_id: None,
        auth_server: None,
        access_token: Some(session.minecraft_token.clone()),
        client_token: None,
        cape_id: None,
    };
    store_active_account(acc);
    Ok(json!({ "username": session.username, "uuid": session.uuid, "expires_at": session.expires_at }))
}

/// Add (or replace, matched by name) an account, make it the active one and mark setup as done.
fn store_active_account(acc: Account) {
    let mut store = AccountStore::load();
    if let Some(i) = store.accounts.iter().position(|a| a.username == acc.username) {
        store.accounts[i] = acc;
        store.active = i;
    } else {
        store.add(acc);
    }
    store.save();
    let mut s = Settings::load();
    s.setup_done = true;
    s.save();
}

/// Step 2: block on a worker thread until the player approves (kept for callers that drive the polling themselves).
/// Live Minecraft version catalog (Fabric Meta + Mojang manifest, built-in list when offline).
#[tauri::command(rename_all = "camelCase")]
async fn get_available_mc_versions() -> R<Value> {
    blocking(|| serde_json::to_value(luminos_core::versions::load()).map_err(err)).await
}

/// Microsoft sign-in, browser flow: the page to open. The player signs in, lands on a blank page and pastes its address back.
#[tauri::command(rename_all = "camelCase")]
async fn ms_auth_begin() -> R<Value> {
    let id = luminos_core::msauth::client_id().ok_or_else(|| NO_MS_ID.to_string())?;
    Ok(json!({ "url": luminos_core::msauth::authorize_url(&id), "redirect": luminos_core::msauth::DESKTOP_REDIRECT }))
}

/// Microsoft sign-in, browser flow, step 2: the pasted address (or bare code) -> Microsoft tokens -> Xbox Live -> XSTS -> Minecraft profile.
#[tauri::command(rename_all = "camelCase")]
async fn ms_auth_complete(pasted: String) -> R<Value> {
    blocking(move || {
        let id = luminos_core::msauth::client_id().ok_or_else(|| NO_MS_ID.to_string())?;
        let code = luminos_core::msauth::code_from_redirect(&pasted).map_err(err)?;
        let (access, refresh) = luminos_core::msauth::exchange_code(&id, &code).map_err(err)?;
        let session = luminos_core::msauth::minecraft_login(&access, &refresh).map_err(err)?;
        save_ms_session(&session)
    })
    .await
}

/// Microsoft sign-in, embedded window: opens Microsoft's page in a Tauri `WebviewWindow`, watches for the redirect to
/// `oauth20_desktop.srf?code=...`, closes the window and finishes the Xbox Live -> XSTS -> Minecraft chain in the
/// background. The result arrives on the `ms-login` event (`{ ok, username?, uuid?, error? }`), like the device-code flow.
#[tauri::command(rename_all = "camelCase")]
async fn ms_auth_window(app: AppHandle) -> R<Value> {
    use tauri::{WebviewUrl, WebviewWindowBuilder};
    let id = luminos_core::msauth::client_id().ok_or_else(|| NO_MS_ID.to_string())?;
    let url = luminos_core::msauth::authorize_url(&id);
    if let Some(old) = app.get_webview_window("ms-signin") {
        let _ = old.close();
    }
    let handled = Arc::new(AtomicBool::new(false));
    let nav_app = app.clone();
    let nav_id = id.clone();
    let parsed: tauri::Url = url.parse().map_err(err)?;
    WebviewWindowBuilder::new(&app, "ms-signin", WebviewUrl::External(parsed))
        .title("Sign in to Microsoft")
        .inner_size(520.0, 720.0)
        .center()
        .on_navigation(move |u| {
            let s = u.as_str();
            if !s.starts_with(luminos_core::msauth::DESKTOP_REDIRECT) {
                return true;
            }
            // The redirect lands on a blank Microsoft page; take the code from its address and never show that page.
            if !handled.swap(true, Ordering::SeqCst) {
                let (app2, id2, redirected) = (nav_app.clone(), nav_id.clone(), s.to_string());
                std::thread::spawn(move || {
                    let result: R<Value> = (|| {
                        let code = luminos_core::msauth::code_from_redirect(&redirected).map_err(err)?;
                        let (access, refresh) = luminos_core::msauth::exchange_code(&id2, &code).map_err(err)?;
                        let session = luminos_core::msauth::minecraft_login(&access, &refresh).map_err(err)?;
                        save_ms_session(&session)
                    })();
                    let payload = match result {
                        Ok(v) => json!({ "ok": true, "username": v["username"], "uuid": v["uuid"] }),
                        Err(e) => json!({ "ok": false, "error": e }),
                    };
                    if let Some(w) = app2.get_webview_window("ms-signin") {
                        let _ = w.close();
                    }
                    let _ = app2.emit("ms-login", payload);
                });
            }
            false
        })
        .build()
        .map_err(err)?;
    Ok(json!({ "url": url, "window": "ms-signin" }))
}

/// Instant offline sign-in: any valid name, deterministic UUID, active immediately.
#[tauri::command(rename_all = "camelCase")]
async fn login_offline(username: String) -> R<Value> {
    blocking(move || {
        let name = username.trim().to_string();
        if !luminos_core::accounts::valid_username(&name) {
            return Err("Names are 3 to 16 letters, numbers or underscores.".to_string());
        }
        let acc = Account::offline(&name);
        let out = json!({ "username": acc.username, "uuid": acc.uuid });
        store_active_account(acc);
        Ok(out)
    })
    .await
}

/// Ely.by sign-in (username or email + password) against its authlib-injector API.
#[tauri::command(rename_all = "camelCase")]
async fn login_elyby(username: String, password: String) -> R<Value> {
    blocking(move || {
        let acc = luminos_core::yggdrasil::authenticate(AccountKind::Elyby, luminos_core::yggdrasil::ELY_API_ROOT, username.trim(), &password).map_err(err)?;
        let out = json!({ "username": acc.username, "uuid": acc.uuid });
        store_active_account(acc);
        Ok(out)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
async fn ms_device_finish(device_code: String, expires_in: u64, interval: u64) -> R<Value> {
    blocking(move || finish_microsoft_login(device_code, expires_in, interval)).await
}

/// One call for the whole Microsoft sign-in: returns the code to show now, then keeps polling in the
/// background and reports through the `ms-login` event: `{ ok, username?, uuid?, error? }`.
#[tauri::command(rename_all = "camelCase")]
async fn start_microsoft_device_login(app: AppHandle) -> R<Value> {
    let begun = ms_device_begin().await?;
    let (dc, exp, int) = (
        begun["device_code"].as_str().unwrap_or_default().to_string(),
        begun["expires_in"].as_u64().unwrap_or(900),
        begun["interval"].as_u64().unwrap_or(5),
    );
    std::thread::spawn(move || {
        let payload = match finish_microsoft_login(dc, exp, int) {
            Ok(v) => json!({ "ok": true, "username": v["username"], "uuid": v["uuid"] }),
            Err(e) => json!({ "ok": false, "error": e }),
        };
        let _ = app.emit("ms-login", payload);
    });
    Ok(begun)
}

/// Look a player up through Mojang only. Three outcomes: found, no such player, no skin set.
#[tauri::command(rename_all = "camelCase")]
async fn mojang_skin_lookup(name: String) -> R<Value> {
    use luminos_core::skinlookup::{lookup, Outcome};
    blocking(move || {
        Ok(match lookup(name.trim()).map_err(err)? {
            Outcome::NoSuchPlayer => json!({ "status": "no_such_player" }),
            Outcome::NoSkin { name, uuid } => json!({ "status": "no_skin", "name": name, "uuid": uuid }),
            Outcome::Found(f) => json!({ "status": "found", "name": f.name, "uuid": f.uuid, "slim": f.slim, "png": format!("data:image/png;base64,{}", b64(&f.png)) }),
        })
    })
    .await
}

/// Set the signed-in Microsoft account's skin through Mojang, so the server serves it to everyone.
#[tauri::command(rename_all = "camelCase")]
async fn mojang_skin_apply(png_b64: String, slim: bool) -> R<()> {
    blocking(move || {
        let store = AccountStore::load();
        let acc = store.active().ok_or_else(|| "No account is signed in.".to_string())?;
        if acc.kind != luminos_core::accounts::AccountKind::Microsoft {
            return Err("Only a Microsoft account can change its skin on Mojang. Offline accounts have no Mojang skin.".to_string());
        }
        let token = acc.access_token.clone().ok_or_else(|| "Sign in again: the saved session has no token.".to_string())?;
        let png = luminos_core::skinlookup::b64_decode(png_b64.rsplit(',').next().unwrap_or("")).map_err(err)?;
        luminos_core::skinlookup::upload(&token, &png, slim).map_err(err)
    })
    .await
}

/// Persist the locker next to the other config so the client can read it after a restart.
/// Export an instance as a .mrpack into the user's Documents/Luminos folder and return the path.
#[tauri::command(rename_all = "camelCase")]
async fn export_instance(id: String) -> R<String> {
    blocking(move || {
        let inst = instances::get_or_create(&id, None).map_err(err)?;
        let home = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).map(std::path::PathBuf::from).unwrap_or_else(std::env::temp_dir);
        let dir = home.join("Documents").join("Luminos");
        let file: String = inst.name.chars().map(|c| if c.is_alphanumeric() || c == ' ' || c == '-' { c } else { '_' }).collect();
        let dest = dir.join(format!("{file}.mrpack"));
        luminos_core::mrpack::export(&inst, &dest).map_err(err)?;
        Ok(dest.to_string_lossy().to_string())
    })
    .await
}

/// Save the Locker (equipped items, skin) where the Luminos Client reads it, next to accounts.json.
#[tauri::command(rename_all = "camelCase")]
async fn locker_save(json: String) -> R<()> {
    blocking(move || {
        serde_json::from_str::<Value>(&json).map_err(err)?;
        let dir = luminos_core::paths::accounts_file().parent().map(|p| p.to_path_buf()).ok_or("no config directory".to_string())?;
        std::fs::write(dir.join("luminos-cosmetics.json"), json).map_err(err)
    })
    .await
}

/// Settings the in-game client reads: luminos-client-settings.json (theme, crosshair, keystrokes, fog, fonts, classic client).
#[tauri::command(rename_all = "camelCase")]
async fn write_client_settings(json: String) -> R<()> {
    blocking(move || {
        serde_json::from_str::<Value>(&json).map_err(err)?;
        let dir = luminos_core::paths::accounts_file().parent().map(|p| p.to_path_buf()).ok_or("no config directory".to_string())?;
        std::fs::write(dir.join("luminos-client-settings.json"), json).map_err(err)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
async fn create_account(name: String) -> R<()> {
    blocking(move || {
        let mut store = AccountStore::load();
        store.add(Account::offline(&name));
        store.save();
        let mut s = Settings::load();
        s.setup_done = true;
        s.save();
        Ok(())
    })
    .await
}

/// Presets offered by the "New Instance" dialog: `competitive` (Luminos Competitive: the performance bundle), `clean` (Clean Fabric: Fabric only),
/// `modded` (Fabric API + Mod Menu + Cloth Config as a base for the player's own mods). Third-party mods other than the ones named by the
/// preset are never installed automatically.
fn apply_preset(inst: &instances::Instance, kind: &str) -> Vec<Value> {
    let slugs: Vec<&str> = match kind {
        "competitive" => preset::LUMINOS_CLIENT.iter().filter(|m| m.default_on).map(|m| m.slug).collect(),
        "modded" => vec!["fabric-api", "modmenu", "cloth-config"],
        _ => vec![],
    };
    if slugs.is_empty() {
        return vec![];
    }
    let mods: Vec<&preset::PresetMod> = preset::LUMINOS_CLIENT.iter().filter(|m| slugs.contains(&m.slug)).collect();
    preset::install(inst, &mods, |_, _, _| {}).skipped.into_iter().map(|(n, why)| json!({ "name": n, "reason": why })).collect()
}

#[tauri::command(rename_all = "camelCase")]
async fn create_instance(name: String, mc: String, with_preset: Option<bool>, memory_mb: Option<u32>, preset: Option<String>) -> R<Value> {
    blocking(move || {
        let mut inst = instances::create(&name, &mc, Loader::Fabric, None).map_err(err)?;
        if let Some(mb) = memory_mb {
            inst.memory_mb = Some(mb.clamp(2048, 16384));
        }
        let kind = preset.unwrap_or_else(|| if with_preset.unwrap_or(false) { "competitive".into() } else { "clean".into() });
        inst.preset = Some(kind.clone());
        inst.save().map_err(err)?;
        let dropped = apply_preset(&inst, &kind);
        Ok(json!({ "instance": inst, "dropped": dropped }))
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
async fn list_instances() -> R<Value> {
    blocking(|| {
        // The built-in instance always exists, so the switcher is never empty.
        let _ = instances::get_or_create(instances::DEFAULT_ID, None).map_err(err)?;
        Ok(json!(instances::list()))
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
async fn get_instance(instance_id: String, mc_version: Option<String>) -> R<Value> {
    blocking(move || Ok(json!(instances::get_or_create(&instance_id, mc_version.as_deref()).map_err(err)?))).await
}

#[tauri::command(rename_all = "camelCase")]
async fn update_instance(instance_id: String, name: Option<String>, memory_mb: Option<u32>, mc_version: Option<String>) -> R<Value> {
    blocking(move || {
        let mut inst = instances::get_or_create(&instance_id, mc_version.as_deref()).map_err(err)?;
        if let Some(n) = name.filter(|n| !n.trim().is_empty()) {
            inst.name = n.trim().to_string();
        }
        if let Some(mb) = memory_mb {
            inst.memory_mb = Some(mb.clamp(2048, 16384));
        }
        if let Some(v) = mc_version.filter(|v| !v.is_empty()) {
            if v != inst.mc_version {
                inst.mc_version = v;
                inst.loader_version = None;
            }
        }
        inst.save().map_err(err)?;
        Ok(json!(inst))
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
async fn duplicate_instance(instance_id: String) -> R<Value> {
    blocking(move || {
        let src = instances::get_or_create(&instance_id, None).map_err(err)?;
        Ok(json!(instances::duplicate(&src.id).map_err(err)?))
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
async fn delete_instance(instance_id: String) -> R<Value> {
    blocking(move || {
        instances::delete(&instance_id).map_err(err)?;
        // Deleting the last instance recreates the built-in one so the launcher always has something to launch.
        let _ = instances::get_or_create(instances::DEFAULT_ID, None).map_err(err)?;
        Ok(json!(instances::list()))
    })
    .await
}

/// Starts the game on its own thread. Three event streams reach the window:
///  - `launch-progress` `{ stage, percent, detail, stepIndex, totalSteps, logLine? }` across six real stages (see `launch_watch`),
///  - `launch` (preparing -> client -> launching -> running -> exited | failed), kept for the existing screens,
///  - `game-state` (idle | preparing | running | crashed). "running" is sent only once Minecraft has really opened its window.
#[tauri::command(rename_all = "camelCase")]
async fn launch_instance(app: AppHandle, state: tauri::State<'_, game::GameProcessState>, id: String, quick: Option<String>, world_path: Option<String>, mc_version: Option<String>, engine_preset: Option<String>, window_mode: Option<String>) -> R<()> {
    let inst = instances::get_or_create(&id, mc_version.as_deref()).map_err(err)?;
    // The launcher resolves the instance for the selected version; refuse a mismatch instead of silently starting another Minecraft.
    if let Some(want) = mc_version.as_deref() {
        if !want.is_empty() && want != inst.mc_version {
            return Err(format!("Instance \"{}\" is Minecraft {}, but {} is selected", inst.name, inst.mc_version, want));
        }
    }
    // Exported for the game process (inherited): which engine preset and window mode the player picked in the launcher.
    if let Some(p) = engine_preset.as_deref() { std::env::set_var("LUMINOS_ENGINE_PRESET", p); }
    if let Some(m) = window_mode.as_deref() { std::env::set_var("LUMINOS_WINDOW_MODE", m); }
    let gen = state.begin(&inst.id)?;
    {
        use tauri::Manager;
        if let Some(win) = app.get_webview_window("main") { fit_window(&win); }
    }
    let _ = app.emit("game-state", json!({ "status": "preparing", "pid": null, "instance": inst.id }));
    std::thread::spawn(move || {
        let emit = |v: Value| {
            let _ = app.emit("launch", v);
        };
        let step = |n: u8, pct: u8, detail: String, line: &str| {
            let _ = app.emit("launch-progress", launch_watch::progress(n, pct, detail).with_log(line));
        };
        // A launch that cannot finish ends in the diagnostic dialog with the real reason, never in a silent reset.
        let fail = |msg: String| {
            game::finish_crashed(&app, gen, None, msg.clone());
            emit(json!({ "id": inst.id, "phase": "failed", "error": msg }));
        };
        let settings = Settings::load();
        let account = AccountStore::load().active().cloned().unwrap_or_else(|| Account::offline("Player"));
        let version = env!("CARGO_PKG_VERSION");

        // Stage 1: Java. The managed runtime is resolved (and downloaded if missing) inside `launch::prepare`; say so honestly.
        step(1, 10, format!("Checking Java runtime for Minecraft {} (the managed runtime is fetched if it is missing)...", inst.mc_version), "");
        let progress = Progress::new();
        let stop = Arc::new(AtomicBool::new(false));
        let phase = Arc::new(std::sync::atomic::AtomicU8::new(1));
        {
            let (p, stop, ph, app2, id2) = (progress.clone(), stop.clone(), phase.clone(), app.clone(), inst.id.clone());
            std::thread::spawn(move || {
                while !stop.load(Ordering::Relaxed) {
                    let _ = app2.emit("launch", json!({ "id": id2, "phase": "preparing", "stage": p.stage(), "fraction": p.fraction(), "bytes": p.bytes.load(Ordering::Relaxed) }));
                    if ph.load(Ordering::Relaxed) == 3 {
                        // Stage 3 spans 45% -> 60% while Minecraft, libraries and assets are verified or downloaded.
                        let pct = 45 + (p.fraction().clamp(0.0, 1.0) * 15.0) as u8;
                        let _ = app2.emit("launch-progress", launch_watch::progress(3, pct, "Verifying Minecraft and Fabric Loader libraries, assets and natives...").with_log(p.stage()));
                    }
                    std::thread::sleep(std::time::Duration::from_millis(150));
                }
            });
        }
        // Queued switches ("applies next launch") are applied now, before the game starts.
        match luminos_core::pending::apply_all(&inst.game_dir()) {
            Ok(log) if !log.is_empty() => emit(json!({ "id": inst.id, "phase": "pending-applied", "log": log })),
            Err(e) => {
                stop.store(true, Ordering::Relaxed);
                return fail(err(e));
            }
            _ => {}
        }
        // Stage 2: the Luminos Client (title screen, Right Ctrl panel, HUD) only exists if its jar is in mods/ before Fabric starts.
        // Every older luminos-client* jar is deleted first, so a stale version can never be the one that boots.
        step(2, 25, format!("Cleaning old client mods and injecting Luminos Client v{version}..."), "");
        let client = game::ensure_client(&app, &inst);
        emit(json!({ "id": inst.id, "phase": "client", "client": client }));
        let client_jar = client["jar"].as_str().map(String::from);
        let purged = client["purged"].as_array().map(|a| a.len()).unwrap_or(0);
        step(
            2,
            30,
            match &client_jar {
                Some(j) => format!("Installed {j}{}", if purged > 0 { format!(" (removed {purged} older client file{})", if purged == 1 { "" } else { "s" }) } else { String::new() }),
                None => client["note"].as_str().unwrap_or("Luminos Client not installed for this instance").to_string(),
            },
            "",
        );
        // A world from the vanilla Minecraft folder is linked (not copied) into this instance so quick play can open it.
        if let Some(wp) = world_path.as_deref() {
            if let Err(e) = luminos_core::worlds::link_world(&inst.game_dir(), std::path::Path::new(wp)) {
                emit(json!({ "id": inst.id, "phase": "notice", "note": format!("Could not open that world directly: {e:#}") }));
            }
        }
        // Stage 3: Minecraft client, libraries, assets, Java.
        phase.store(3, Ordering::Relaxed);
        step(3, 45, format!("Verifying Minecraft {} & Fabric Loader libraries...", inst.mc_version), "");
        let prep = launch::prepare(&inst, &settings, &progress);
        stop.store(true, Ordering::Relaxed);
        let prep = match prep {
            Ok(p) => p,
            Err(e) => return fail(err(e)),
        };
        if !state_is_current(&app, gen) {
            return; // Cancel was pressed while files were downloading
        }
        // Stage 4: the performance stack that sits in mods/ next to the client.
        step(4, 65, format!("Syncing performance stack: {}", game::perf_stack(&inst)), "");
        // Never start vanilla by accident: a Fabric instance must boot through Fabric Loader's KnotClient.
        if inst.loader == Loader::Fabric && !prep.version.main_class.contains("KnotClient") {
            return fail(format!("Fabric Loader was not set up for this instance (main class {}). Luminos will not start plain Minecraft instead.", prep.version.main_class));
        }
        // Last check before the JVM exists: exactly one Luminos Client jar, and it is the one we just installed.
        if let Some(j) = &client_jar {
            match game::enforce_single_client(&inst, j) {
                Ok(strays) if !strays.is_empty() => emit(json!({ "id": inst.id, "phase": "notice", "note": format!("Removed stale client jar(s) before launch: {}", strays.join(", ")) })),
                Ok(_) => {}
                Err(e) => return fail(e),
            }
        }
        emit(json!({ "id": inst.id, "phase": "launching", "mods": serde_json::to_value(&prep.mod_report).unwrap_or(Value::Null) }));
        // Stage 5: spawn the JVM with piped stdout/stderr (luminos-core's reader threads fill `h.log`).
        step(5, 80, format!("Starting LuminosClient JVM process (Java {})...", prep.java_major), "");
        match launch::spawn_ext(&inst, &settings, &account, &prep, quick.as_deref()) {
            Ok(h) => {
                // Remember the child now so Cancel can kill it, but stay in "preparing" until the window really opens.
                if !app.state::<game::GameProcessState>().attach_child(h.child.clone(), gen) {
                    h.kill();
                    return;
                }
                let pid = app.state::<game::GameProcessState>().snapshot().pid;
                step(5, 80, format!("Starting LuminosClient JVM process (PID {})...", pid.map(|p| p.to_string()).unwrap_or_else(|| "?".into())), "");
                // Stage 6: follow the game's own output until its window is open (or it dies first).
                let opened = Arc::new(AtomicBool::new(false));
                let exited = Arc::new(AtomicBool::new(false));
                {
                    let (app2, log, child, opened, exited, id2) = (app.clone(), h.log.clone(), h.child.clone(), opened.clone(), exited.clone(), inst.id.clone());
                    std::thread::spawn(move || {
                        let mut tr = launch_watch::Tracker::new(80);
                        let began = std::time::Instant::now();
                        let go_running = |why: &str, detail: &str| {
                            if app2.state::<game::GameProcessState>().mark_running(gen) {
                                opened.store(true, Ordering::Relaxed);
                                let _ = app2.emit("launch-progress", launch_watch::progress(6, 100, detail).with_log(why));
                                let _ = app2.emit("launch", json!({ "id": id2, "phase": "running", "pid": pid }));
                                let _ = app2.emit("game-state", json!({ "status": "running", "pid": pid, "instance": id2 }));
                            }
                        };
                        while !exited.load(Ordering::Relaxed) && !opened.load(Ordering::Relaxed) {
                            let tick = match log.lock() {
                                Ok(l) => tr.feed(&l),
                                Err(_) => break,
                            };
                            if tick.window_open {
                                go_running(&tick.last_line, "Minecraft window is open");
                                break;
                            }
                            if tick.changed {
                                let _ = app2.emit("launch-progress", launch_watch::progress(6, tick.percent.min(99), tick.detail.clone()).with_log(tick.last_line.clone()));
                            }
                            // Safety net: a game that is alive after 3 minutes but never printed a window line (custom logging) is not left on a bar forever.
                            if began.elapsed() > std::time::Duration::from_secs(180) && child.lock().map(|mut c| matches!(c.try_wait(), Ok(None))).unwrap_or(false) {
                                go_running("no window line in the log; the process is alive", "Minecraft is running");
                                break;
                            }
                            std::thread::sleep(std::time::Duration::from_millis(120));
                        }
                    });
                }
                emit(json!({ "id": inst.id, "phase": "starting", "pid": pid }));
                // Keep Discord's state in step with the game: ask the in-game agent for its world/server every few seconds.
                let watching = Arc::new(AtomicBool::new(true));
                {
                    let w = watching.clone();
                    std::thread::spawn(move || {
                        discord::set_world("menus", None);
                        while w.load(Ordering::Relaxed) {
                            std::thread::sleep(std::time::Duration::from_secs(5));
                            if let Some(hub) = luminos_core::agent::global().filter(|h| h.connected()) {
                                let _ = hub.send(json!({ "t": "snapshot" }));
                                if let Some(hello) = hub.hello() {
                                    let world = hello["world"].as_str().unwrap_or("menus").to_string();
                                    let server = hello["server"].as_str().filter(|s| !s.is_empty()).map(String::from);
                                    discord::set_world(&world, server);
                                }
                            }
                        }
                        discord::clear_world();
                    });
                }
                // Polls `try_wait` every 400 ms: returns the moment Minecraft quits, whether the player closed the window or pressed Stop Game.
                let code = launch::wait_and_record(&h);
                exited.store(true, Ordering::Relaxed);
                watching.store(false, Ordering::Relaxed);
                // Tell the window first. Syncing settings below can take a moment and must not keep the button on "Running".
                if !opened.load(Ordering::Relaxed) && code != 0 {
                    // Died before its window opened: show the real last lines, not a silent reset.
                    game::finish_crashed(&app, gen, Some(code), launch_watch::error_log(&h.log_tail(300), 30));
                } else {
                    game::finish(&app, gen, Some(code));
                }
                // Push whatever the player changed in this session (keybinds, HUD layout, servers) to the shared store.
                let synced = if std::env::var_os("LUMINOS_NO_SYNC").is_none() {
                    luminos_core::sync::Syncer::new(Default::default()).reconcile(&inst.id, &inst.game_dir()).ok()
                } else {
                    None
                };
                emit(json!({ "id": inst.id, "phase": "exited", "code": code, "log": h.log_tail(60), "sync": serde_json::to_value(&synced).unwrap_or(Value::Null) }));
            }
            Err(e) => fail(err(e)),
        }
    });
    Ok(())
}

fn state_is_current(app: &AppHandle, gen: u64) -> bool {
    app.state::<game::GameProcessState>().is_current(gen)
}

/// Empty path means the default `sync-export` folder inside the Luminos data directory.
fn sync_dir(p: &str) -> std::path::PathBuf {
    if p.is_empty() { luminos_core::paths::root().join("sync-export") } else { std::path::PathBuf::from(p) }
}

/// Reconcile every instance with the shared store now; returns one report per instance.
#[tauri::command(rename_all = "camelCase")]
async fn sync_run() -> R<Value> {
    blocking(|| {
        let s = luminos_core::sync::Syncer::new(Default::default());
        let mut out = serde_json::Map::new();
        for i in instances::list() {
            let rep = s.reconcile(&i.id, &i.game_dir()).map_err(err)?;
            out.insert(i.name.clone(), serde_json::to_value(rep).map_err(err)?);
        }
        Ok(Value::Object(out))
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
async fn sync_export(path: String) -> R<usize> {
    blocking(move || luminos_core::sync::Syncer::new(Default::default()).export(&sync_dir(&path)).map_err(err)).await
}

#[tauri::command(rename_all = "camelCase")]
async fn sync_import(path: String) -> R<usize> {
    blocking(move || luminos_core::sync::Syncer::new(Default::default()).import(&sync_dir(&path)).map_err(err)).await
}

#[tauri::command(rename_all = "camelCase")]
async fn mod_report(id: String) -> R<Value> {
    blocking(move || {
        let f = luminos_core::paths::instances_dir().join(id).join("resolve-report.json");
        Ok(std::fs::read_to_string(f).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or(Value::Null))
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
async fn modrinth_search(query: String, kind: String, limit: u32) -> R<Value> {
    blocking(move || {
        let q = modrinth::SearchQuery {
            text: query,
            project_type: kind,
            loader: Some("fabric".into()),
            game_version: None,
            sort: "downloads".into(),
            offset: 0,
            limit,
        };
        let r = modrinth::search(&q).map_err(err)?;
        Ok(json!({ "total": r.total_hits, "hits": r.hits }))
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
async fn install_mod(instance: String, slug: String) -> R<Vec<String>> {
    blocking(move || {
        let inst = instances::get_or_create(&instance, None).map_err(err)?;
        content::install_project(&inst, &slug, content::Kind::Mod).map_err(err)
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
async fn builtin_skins() -> R<Value> {
    blocking(|| {
        let skins: Vec<Value> = cosmetics::SKINS
            .iter()
            .map(|s| json!({ "id": s.id, "name": s.name, "blurb": s.blurb, "slim": s.slim, "png": format!("data:image/png;base64,{}", b64(s.png)) }))
            .collect();
        let capes: Vec<Value> = cosmetics::CAPES
            .iter()
            .map(|c| json!({ "id": c.id, "name": c.name, "blurb": c.blurb, "png": format!("data:image/png;base64,{}", b64(c.png)) }))
            .collect();
        Ok(json!({ "skins": skins, "capes": capes }))
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
async fn servers_list() -> R<Value> {
    blocking(|| Ok(serde_json::to_value(servers::load()).map_err(err)?)).await
}

#[tauri::command(rename_all = "camelCase")]
async fn playtime_stats() -> R<Value> {
    blocking(|| {
        let log = playtime::load();
        Ok(json!({ "total": playtime::total(&log), "week": playtime::last_days_total(&log, 7), "streak": playtime::streak(&log),
                   "daily": playtime::daily(&log, 14), "per_instance": playtime::per_instance(&log) }))
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
async fn storage_areas() -> R<Value> {
    blocking(|| {
        let a: Vec<Value> = storage::areas()
            .into_iter()
            .map(|a| json!({ "name": a.name, "detail": a.detail, "bytes": a.bytes, "human": storage::human(a.bytes), "reclaimable": a.reclaimable }))
            .collect();
        Ok(Value::Array(a))
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
async fn clear_cache() -> R<u64> {
    blocking(|| storage::clear_cache().map_err(err)).await
}

#[tauri::command(rename_all = "camelCase")]
async fn check_update() -> R<Value> {
    blocking(|| {
        Ok(match update::check(luminos_core::VERSION).map_err(err)? {
            Some(r) => json!({ "version": r.version, "notes": r.notes, "page": r.page }),
            None => Value::Null,
        })
    })
    .await
}

/// Open an https page in the default browser. Only the Microsoft and GitHub pages Luminos itself sends people to.
#[tauri::command(rename_all = "camelCase")]
fn open_external(url: String) -> R<()> {
    let ok = ["https://www.microsoft.com/", "https://microsoft.com/", "https://login.live.com/", "https://github.com/prashantchataut/Luminos"];
    if !ok.iter().any(|p| url.starts_with(p)) {
        return Err("That address is not one Luminos opens.".into());
    }
    #[cfg(windows)]
    {
        let mut cmd = std::process::Command::new("rundll32");
        cmd.args(["url.dll,FileProtocolHandler", &url]);
        luminos_core::sys::quiet(&mut cmd);
        cmd.spawn().map_err(err)?;
    }
    #[cfg(not(windows))]
    {
        let opener = if cfg!(target_os = "macos") { "open" } else { "xdg-open" };
        std::process::Command::new(opener).arg(&url).spawn().map_err(err)?;
    }
    Ok(())
}

fn update_json(current: &str, r: Option<update::Release>) -> Value {
    match r {
        Some(r) => json!({ "updateAvailable": update::is_newer(&r.version, current), "currentVersion": current, "latestVersion": r.version,
            "downloadUrl": r.setup_url, "assetName": update::SETUP_ASSET, "assetSize": r.setup_size, "sizeBytes": r.setup_size,
            "releaseNotes": r.notes, "publishedAt": r.published_at, "page": r.page }),
        None => json!({ "updateAvailable": false, "currentVersion": current, "latestVersion": current,
            "downloadUrl": null, "assetName": null, "assetSize": 0, "sizeBytes": 0, "releaseNotes": "", "publishedAt": "", "page": null }),
    }
}

/// Ask GitHub (`/releases/latest`, then the release list; the shared HTTP agent sends `User-Agent: Luminos-Launcher/4.0.0`).
/// ALWAYS returns the latest release's download URL, even when this build is already current, so the UI can offer
/// "Reinstall / Test Auto-Updater". Errors are returned to the UI as text, never swallowed.
#[tauri::command(rename_all = "camelCase")]
async fn check_app_update() -> R<Value> {
    blocking(|| {
        let cur = env!("CARGO_PKG_VERSION");
        let latest = update::latest_release().map_err(|e| format!("Could not reach GitHub releases: {e:#}"))?;
        Ok(update_json(cur, latest))
    })
    .await
}

/// Stream the installer to `%TEMP%\Luminos-Setup-Update.exe` with live progress (`update-progress` and
/// `update-download-progress`: percent, done, total, bytesPerSec), verify size / `MZ` header / SHA-256, start the detached
/// `luminos_apply_update.cmd` (waits, runs the NSIS installer with /S, restarts Luminos) and exit this process so the
/// installer can replace the running exe. Works for a newer release and as "Reinstall latest" when already current.
#[tauri::command(rename_all = "camelCase")]
async fn install_app_update(app: AppHandle, download_url: String) -> R<()> {
    let handle = app.clone();
    blocking(move || {
        let dest = std::env::temp_dir().join("Luminos-Setup-Update.exe");
        let started = std::time::Instant::now();
        let say = |phase: &str, done: u64, total: u64| {
            let pct = if total == 0 { 0 } else { (done * 100 / total).min(100) };
            let bps = (done as f64 / started.elapsed().as_secs_f64().max(0.001)) as u64;
            let payload = json!({ "phase": phase, "percent": pct, "done": done, "total": total, "bytesPerSec": bps });
            let _ = handle.emit("update-progress", payload.clone());
            let _ = handle.emit("update-download-progress", payload);
        };
        say("downloading", 0, 0);
        let size = update::download_installer(&download_url, &dest, &mut |done, total| say("downloading", done, total)).map_err(err)?;
        say("installing", size, size);
        update::spawn_apply_script(&dest).map_err(err)?;
        // Give the script a moment to start, then leave so the installer can overwrite Luminos.exe.
        std::thread::sleep(std::time::Duration::from_millis(300));
        Ok(())
    })
    .await?;
    app.exit(0);
    Ok(())
}

static STARTED: std::sync::OnceLock<std::time::Instant> = std::sync::OnceLock::new();

/// The frontend calls this after its first painted frame. With LUMINOS_PERF_FILE set (CI only) the
/// time since process start is written there, so cold start is measured, not guessed.
#[tauri::command(rename_all = "camelCase")]
fn app_ready() {
    if let (Some(t), Ok(path)) = (STARTED.get(), std::env::var("LUMINOS_PERF_FILE")) {
        let _ = std::fs::write(path, format!("{}", t.elapsed().as_millis()));
    }
}

/// Largest share of the monitor the launcher window may take, so it never reaches the Windows taskbar (88%).
const MAX_WORK_AREA_SHARE: f64 = 0.88;

/// Smallest logical window (matches `minWidth`/`minHeight` in tauri.conf.json).
const MIN_WINDOW: (f64, f64) = (940.0, 560.0);

/// Pure sizing rule, unit-tested: a logical size that fits inside `share` of a monitor but never drops below the window minimum.
pub fn clamp_to_monitor(want: (f64, f64), monitor_logical: (f64, f64), share: f64, min: (f64, f64)) -> (f64, f64) {
    let w = want.0.min(monitor_logical.0 * share).max(min.0.min(monitor_logical.0));
    let h = want.1.min(monitor_logical.1 * share).max(min.1.min(monitor_logical.1));
    (w.floor(), h.floor())
}

/// Startup rules for the main window: never always-on-top, never fullscreen, never taller than 88% of the monitor, centered.
/// (A 1080p laptop at 150% scaling has only 720 logical px of height; a fixed 800 px window used to cover the taskbar.)
fn fit_main_window(app: &mut tauri::App) {
    use tauri::Manager;
    let Some(win) = app.get_webview_window("main") else { return };
    fit_window(&win);
}

/// The same rules re-applied when a game launch starts (the launcher must never end up above the game or over the taskbar).
fn fit_window(win: &tauri::WebviewWindow) {
    use tauri::LogicalSize;
    let _ = win.set_always_on_top(false);
    let _ = win.set_fullscreen(false);
    if let Ok(Some(mon)) = win.current_monitor() {
        let scale = mon.scale_factor().max(0.5);
        let size = mon.size();
        let logical = (size.width as f64 / scale, size.height as f64 / scale);
        let (w, h) = clamp_to_monitor((1200.0, 720.0), logical, MAX_WORK_AREA_SHARE, MIN_WINDOW);
        let _ = win.set_size(LogicalSize::new(w, h));
    }
    let _ = win.center();
}

/// Opt-in only (Preferences > "Keep Luminos above other windows"). Default is false and is re-asserted at every start.
#[tauri::command(rename_all = "camelCase")]
fn set_window_always_on_top(window: tauri::WebviewWindow, always_on_top: bool) -> R<()> {
    window.set_always_on_top(always_on_top).map_err(|e| e.to_string())
}

/// Persists the launcher's own choices (selected Minecraft version, engine preset, window mode) next to settings.json.
#[tauri::command(rename_all = "camelCase")]
fn save_launcher_config(config: Value) -> R<()> {
    let path = luminos_core::paths::root().join("launcher.json");
    if let Some(dir) = path.parent() { let _ = std::fs::create_dir_all(dir); }
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, serde_json::to_vec_pretty(&config).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &path).map_err(|e| e.to_string())
}

#[cfg(test)]
mod window_tests {
    use super::clamp_to_monitor;
    #[test]
    fn fits_1080p_at_150_percent() {
        // 1920x1080 @150% = 1280x720 logical: 88% -> 1126x633, still above the 940x560 minimum.
        assert_eq!(clamp_to_monitor((1200.0, 720.0), (1280.0, 720.0), 0.88, (940.0, 560.0)), (1126.0, 633.0));
    }
    #[test]
    fn leaves_big_monitors_alone() {
        assert_eq!(clamp_to_monitor((1200.0, 720.0), (2560.0, 1440.0), 0.88, (940.0, 560.0)), (1200.0, 720.0));
    }
    #[test]
    fn never_below_minimum_on_tiny_screens() {
        assert_eq!(clamp_to_monitor((1200.0, 720.0), (1024.0, 600.0), 0.88, (940.0, 560.0)), (940.0, 560.0));
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let _ = STARTED.set(std::time::Instant::now());
    tauri::Builder::default()
        .manage(game::GameProcessState::default())
        .setup(|app| {
            // Self-healing on every start: jars that older builds auto-dumped into mods/ are quarantined before any launch can load them.
            std::thread::spawn(|| {
                let _ = instances::get_or_create(instances::DEFAULT_ID, None);
                let n = luminos_core::fastlaunch::quarantine_all_instances();
                if n > 0 {
                    eprintln!("quarantined {n} conflicting mod jar(s)");
                }
            });
            discord::start();
            fit_main_window(app);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            app_ready,
            set_window_always_on_top,
            save_launcher_config,
            bootstrap,
            set_setting,
            name_check,
            create_account,
            ms_device_begin,
            ms_device_finish,
            locker_save,
            export_instance,
            write_client_settings,
            mojang_skin_lookup,
            mojang_skin_apply,
            create_instance,
            list_instances,
            get_instance,
            update_instance,
            duplicate_instance,
            delete_instance,
            game::open_instance_folder,
            launch_instance,
            game::get_game_status,
            game::stop_game,
            game::quit_launcher,
            game::scan_local_worlds_and_servers,
            game::free_memory_mb,
            game::add_saved_server,
            game::open_minecraft_folder,
            game::write_luminos_config,
            game::read_luminos_config,
            game::load_client_config,
            game::save_client_config,
            sync_run,
            sync_export,
            sync_import,
            mod_report,
            modrinth_search,
            install_mod,
            builtin_skins,
            servers_list,
            playtime_stats,
            storage_areas,
            clear_cache,
            check_update,
            check_app_update,
            open_external,
            install_app_update,
            start_microsoft_device_login,
            get_available_mc_versions,
            ms_auth_begin,
            ms_auth_window,
            ms_auth_complete,
            login_offline,
            login_elyby,
            engine::live_snapshot,
            engine::live_apply,
            engine::live_cancel_batch,
            engine::live_events,
            engine::live_pause,
            engine::store_search,
            engine::store_install,
            engine::store_installed,
            engine::dedup_status,
            engine::dedup_run,
            engine::deps_check,
            engine::redact_scrub,
            engine::quickplay_parse,
            engine::quickplay_shortcut,
            engine::profiles_list,
            engine::profile_save,
            engine::profile_clone,
            engine::profile_delete,
            engine::profile_export,
            engine::profile_export_file,
            engine::profile_import,
            engine::profile_open_folder,
            engine::profile_apply,
            engine::ping_minecraft_server,
            engine::server_showcase,
            engine::diagnose_log,
            engine::heal_apply,
            engine::presence_update,
            engine::presence_status,
            engine::presence_preview,
            engine::shares_scan,
            engine::shares_resolve,
            engine::p2p_room_code,
            engine::p2p_guest_listen,
            engine::p2p_host_dial,
            engine::p2p_write,
            engine::p2p_close
        ])
        .run(tauri::generate_context!())
        .expect("error while running Luminos");
}
