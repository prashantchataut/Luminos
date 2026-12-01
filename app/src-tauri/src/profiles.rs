//! Profile / instance manager commands: list, create, edit, clone, export, import, activate and open the folder.
//!
//! The engine (`luminos_core::profiles`) owns the file and every rule; this module only turns it into JSON for the
//! window and reports failures as plain sentences. Every command declares `rename_all = "camelCase"`, which
//! `scripts/audit-ipc.mjs` enforces.
use crate::{blocking, err, R};
use luminos_core::{
    instances::{self, Loader},
    paths,
    profiles::{self, Profile, ProfileStore},
};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

/// The version a brand-new profile falls back to when a caller does not name one.
fn fallback_version() -> String {
    // The newest release the engine knows about; the UI normally passes the version it shows on screen.
    luminos_core::versions::FALLBACK_RELEASES
        .first()
        .map(|v| v.to_string())
        .unwrap_or_else(|| "26.1.2".to_string())
}

fn profile_value(p: &Profile) -> Value {
    let java = luminos_core::repair::java_for_mc(&p.mc_version);
    json!({
        "id": p.id,
        "name": p.name,
        "description": p.description,
        "mc": p.mc_version,
        "loader": p.loader,
        "loaderVersion": p.loader_version,
        "memoryMb": p.memory_mb,
        "memoryLabel": profiles::gb_label(p.memory_mb),
        "preset": p.preset.id(),
        "presetLabel": p.preset.label(),
        "jvmArgs": p.jvm_args,
        "modules": p.modules,
        "mods": p.mods,
        "basedOn": p.based_on,
        "instanceId": p.instance_id,
        "color": p.color,
        "created": p.created,
        "lastPlayed": p.last_played,
        "favorite": p.favorite,
        "java": java,
        // A version Fabric Loader cannot start is offered but never launched (see docs, 1.8.9 note).
        "launchable": !matches!(p.mc_version.as_str(), "1.8.9") && !p.mc_version.starts_with("1.6") && !p.mc_version.starts_with("1.7"),
        "supportedMods": luminos_core::preset::OPTIONAL.iter().map(|m| json!({ "slug": m.slug, "name": m.name, "why": m.why })).collect::<Vec<_>>(),
        "flagPresets": luminos_core::jvmflags::FlagPreset::ALL.iter().map(|f| json!({ "id": f.id(), "label": f.label() })).collect::<Vec<_>>(),
    })
}

fn store_json(s: &ProfileStore) -> Value {
    json!({
        "profiles": s.profiles.iter().map(profile_value).collect::<Vec<_>>(),
        "active": s.active,
        "current": s.current().map(profile_value),
        "ramMinMb": profiles::RAM_MIN_MB,
        "ramMaxMb": profiles::RAM_MAX_MB,
        "ramStepMb": profiles::RAM_STEP_MB,
        "file": profiles::file_path().display().to_string(),
    })
}

/// Everything the Profile screen and the Home pill need, in one call (a launch never waits for two round trips).
#[tauri::command(rename_all = "camelCase")]
pub async fn profiles_list(version: Option<String>) -> R<Value> {
    blocking(move || {
        let fb = version.unwrap_or_else(fallback_version);
        Ok(store_json(&ProfileStore::load(&fb)))
    })
    .await
}

/// Create (or update, when `id` is given) a profile and return the whole store.
#[tauri::command(rename_all = "camelCase")]
pub async fn profile_save(patch: Value, version: Option<String>) -> R<Value> {
    blocking(move || {
        let fb = version.unwrap_or_else(fallback_version);
        let mut store = ProfileStore::load(&fb);
        let id = patch.get("id").and_then(|v| v.as_str()).unwrap_or_default().to_string();
        // Editing starts from the saved profile (so a field the dialog does not send keeps its value);
        // creating starts from a default one.
        let mut p: Profile = if id.is_empty() { Profile::default() } else { store.get(&id).cloned().ok_or_else(|| "That profile no longer exists".to_string())? };
        if let Some(base) = patch.get("basedOn").and_then(|v| v.as_str()) {
            if let Some(b) = profiles::BUILTINS.iter().find(|b| b.id == base) {
                let mut seed = Profile::from_builtin(b, luminos_core::store::now_unix());
                // The patch below still wins over the built-in's values.
                seed.id = p.id.clone();
                if p.mc_version.is_empty() { p = seed; }
            }
        }
        // An edit keeps its id; a new profile takes its id from the name (the engine de-duplicates it).
        p.id = if id.is_empty() { luminos_core::paths::slugify(patch.get("name").and_then(|v| v.as_str()).unwrap_or("")) } else { id.clone() };
        let str_field = |k: &str, into: &mut String| {
            if let Some(v) = patch.get(k).and_then(|v| v.as_str()) {
                *into = v.to_string();
            }
        };
        str_field("name", &mut p.name);
        str_field("description", &mut p.description);
        str_field("mc", &mut p.mc_version);
        str_field("jvmArgs", &mut p.jvm_args);
        // `based_on` is Option<String> in the engine and the UI sends `basedOn: string | null`, so an explicit
        // empty value or null clears the link instead of storing "".
        if let Some(v) = patch.get("basedOn") {
            p.based_on = v.as_str().filter(|v| !v.is_empty()).map(str::to_string);
        }
        if let Some(mb) = patch.get("memoryMb").and_then(|v| v.as_u64()) {
            p.memory_mb = profiles::clamp_ram(mb as u32);
        }
        if let Some(s) = patch.get("preset").and_then(|v| v.as_str()) {
            if let Some(f) = luminos_core::jvmflags::FlagPreset::parse(s) {
                p.preset = f;
            }
        }
        if let Some(a) = patch.get("modules").and_then(|v| v.as_array()) {
            p.modules = a.iter().filter_map(|m| m.as_str().map(String::from)).collect();
        }
        if let Some(a) = patch.get("mods").and_then(|v| v.as_array()) {
            p.mods = a.iter().filter_map(|m| m.as_str().map(String::from)).collect();
        }
        if let Some(f) = patch.get("favorite").and_then(|v| v.as_bool()) {
            p.favorite = f;
        }
        if let Some(l) = patch.get("loader").and_then(|v| v.as_str()) {
            p.loader = match l.to_ascii_lowercase().as_str() {
                "vanilla" => Loader::Vanilla,
                "quilt" => Loader::Quilt,
                "forge" => Loader::Forge,
                "neoforge" => Loader::NeoForge,
                _ => Loader::Fabric,
            };
        }
        let saved = if id.is_empty() {
            let id = store.add(p, &fb);
            store.active = Some(id.clone());
            id
        } else {
            store.update(p, &fb).map_err(err)?;
            store.active = Some(id.clone());
            id
        };
        store.save().map_err(err)?;
        Ok(json!({ "saved": saved, "store": store_json(&store) }))
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
pub async fn profile_clone(id: String, version: Option<String>) -> R<Value> {
    blocking(move || {
        let fb = version.unwrap_or_else(fallback_version);
        let mut store = ProfileStore::load(&fb);
        let new_id = store.clone_profile(&id, &fb).map_err(err)?;
        store.save().map_err(err)?;
        Ok(json!({ "id": new_id, "store": store_json(&store) }))
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
pub async fn profile_delete(id: String, version: Option<String>) -> R<Value> {
    blocking(move || {
        let fb = version.unwrap_or_else(fallback_version);
        let mut store = ProfileStore::load(&fb);
        store.delete(&id).map_err(err)?;
        store.save().map_err(err)?;
        Ok(store_json(&store))
    })
    .await
}

#[tauri::command(rename_all = "camelCase")]
pub async fn profile_set_active(id: String, version: Option<String>) -> R<Value> {
    blocking(move || {
        let fb = version.unwrap_or_else(fallback_version);
        let mut store = ProfileStore::load(&fb);
        store.set_active(&id).map_err(err)?;
        store.save().map_err(err)?;
        Ok(store_json(&store))
    })
    .await
}

fn documents_dir() -> PathBuf {
    std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir)
        .join("Documents")
        .join("Luminos")
        .join("profiles")
}

fn safe_file_name(name: &str) -> String {
    let s: String = name
        .chars()
        .map(|c| if c.is_alphanumeric() || c == ' ' || c == '-' || c == '_' { c } else { '_' })
        .collect();
    let s = s.trim().to_string();
    if s.is_empty() { "profile".to_string() } else { s.chars().take(80).collect() }
}

/// Write one profile as JSON into `Documents/Luminos/profiles/` and return the path that was written.
#[tauri::command(rename_all = "camelCase")]
pub async fn profile_export(id: String, version: Option<String>) -> R<Value> {
    blocking(move || {
        let fb = version.unwrap_or_else(fallback_version);
        let store = ProfileStore::load(&fb);
        let p = store.get(&id).ok_or_else(|| "That profile no longer exists".to_string())?;
        let dir = documents_dir();
        let path = dir.join(format!("{}.json", safe_file_name(&p.name)));
        profiles::export_to(p, &path).map_err(err)?;
        Ok(json!({ "path": path.display().to_string(), "json": profiles::export_json(p).map_err(err)? }))
    })
    .await
}

/// Read a profile from JSON text (a pasted export or a chosen file) and add it to the store.
#[tauri::command(rename_all = "camelCase")]
pub async fn profile_import(text: String, version: Option<String>) -> R<Value> {
    blocking(move || {
        let fb = version.unwrap_or_else(fallback_version);
        let p = profiles::import_json(&text, &fb).map_err(err)?;
        let mut store = ProfileStore::load(&fb);
        let id = store.add(p, &fb);
        store.save().map_err(err)?;
        Ok(json!({ "id": id, "store": store_json(&store) }))
    })
    .await
}

/// The JSON of one profile, for the "Copy JSON" button (no file is written).
#[tauri::command(rename_all = "camelCase")]
pub async fn profile_json(id: String, version: Option<String>) -> R<String> {
    blocking(move || {
        let fb = version.unwrap_or_else(fallback_version);
        let store = ProfileStore::load(&fb);
        let p = store.get(&id).ok_or_else(|| "That profile no longer exists".to_string())?;
        // A tail expression has no `?` to convert through, so the anyhow error is flattened here.
        profiles::export_json(p).map_err(err)
    })
    .await
}

/// Open this profile's game folder (its instance folder when one exists, the instances root otherwise).
#[tauri::command(rename_all = "camelCase")]
pub async fn profile_open_folder(id: String, version: Option<String>) -> R<String> {
    blocking(move || {
        let fb = version.unwrap_or_else(fallback_version);
        let store = ProfileStore::load(&fb);
        let p = store.get(&id).ok_or_else(|| "That profile no longer exists".to_string())?;
        let dir = match p.instance_id.as_deref().and_then(|iid| instances::list().into_iter().find(|i| i.id == iid)) {
            Some(inst) => inst.dir(),
            None => paths::instances_dir(),
        };
        open_path(&dir)?;
        Ok(dir.display().to_string())
    })
    .await
}

/// Open a folder in the OS file manager. Windows needs `explorer`, macOS `open`, Linux `xdg-open`.
fn open_path(dir: &Path) -> R<()> {
    std::fs::create_dir_all(dir).map_err(err)?;
    #[cfg(target_os = "windows")]
    let mut cmd = {
        let mut c = std::process::Command::new("explorer");
        c.arg(dir);
        c
    };
    #[cfg(target_os = "macos")]
    let mut cmd = {
        let mut c = std::process::Command::new("open");
        c.arg(dir);
        c
    };
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut cmd = {
        let mut c = std::process::Command::new("xdg-open");
        c.arg(dir);
        c
    };
    luminos_core::sys::quiet(&mut cmd);
    cmd.spawn().map_err(|e| format!("Opening {} failed: {e}", dir.display()))?;
    Ok(())
}
