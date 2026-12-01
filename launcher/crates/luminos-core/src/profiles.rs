//! Launch profiles (5.9.0): one named bundle of Minecraft version, RAM, JVM-flag preset, enabled client modules and
//! custom Modrinth mods. Switching profile switches all of it at once.
//!
//! Four built-in profiles ship with the launcher and cannot be edited or deleted (clone them instead); everything the
//! user makes is stored in `launch-profiles.json` through `store::write_json` (atomic). Profile JSON can be exported
//! and imported; imports come from strangers, so every field is validated and a profile can never name a path.
use crate::{paths, store};
use anyhow::{bail, Context, Result};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

pub const MIN_RAM_MB: u32 = 2048;
pub const MAX_RAM_MB: u32 = 16384;
const MAX_IMPORT_BYTES: usize = 64 * 1024;
const MAX_LIST: usize = 256;

/// JVM flag presets a profile can pick. Ids are what is stored on disk.
pub const JVM_PRESETS: [&str; 4] = ["balanced", "aikar", "low-latency", "low-memory"];

/// The flags behind a preset id. None of them use options removed in recent JDKs (for example `ZGenerational`).
pub fn jvm_args(preset: &str) -> &'static str {
    match preset {
        "aikar" => "-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 -XX:+UnlockExperimentalVMOptions -XX:+DisableExplicitGC -XX:+AlwaysPreTouch -XX:G1NewSizePercent=30 -XX:G1MaxNewSizePercent=40 -XX:G1HeapRegionSize=8M -XX:G1ReservePercent=20 -XX:G1HeapWastePercent=5 -XX:G1MixedGCCountTarget=4 -XX:InitiatingHeapOccupancyPercent=15 -XX:G1MixedGCLiveThresholdPercent=90 -XX:G1RSetUpdatingPauseTimePercent=5 -XX:SurvivorRatio=32 -XX:+PerfDisableSharedMem -XX:MaxTenuringThreshold=1",
        "low-latency" => "-XX:+UseG1GC -XX:MaxGCPauseMillis=50 -XX:+ParallelRefProcEnabled -XX:+DisableExplicitGC",
        "low-memory" => "-XX:+UseSerialGC -Xss512k",
        _ => "-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200",
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct Profile {
    pub id: String,
    pub name: String,
    pub mc_version: String,
    pub memory_mb: u32,
    pub jvm_preset: String,
    /// Built-in client module ids switched on while this profile is active.
    pub modules: Vec<String>,
    /// Modrinth project slugs installed for this profile.
    pub mods: Vec<String>,
    pub builtin: bool,
    pub created: i64,
}

impl Default for Profile {
    fn default() -> Self {
        Profile {
            id: String::new(),
            name: String::new(),
            mc_version: String::new(),
            memory_mb: 4096,
            jvm_preset: "balanced".into(),
            modules: vec![],
            mods: vec![],
            builtin: false,
            created: 0,
        }
    }
}

fn builtin_profile(
    id: &str,
    name: &str,
    mc: &str,
    ram: u32,
    jvm: &str,
    modules: &[&str],
    mods: &[&str],
) -> Profile {
    Profile {
        id: id.into(),
        name: name.into(),
        mc_version: mc.into(),
        memory_mb: ram,
        jvm_preset: jvm.into(),
        modules: modules.iter().map(|s| s.to_string()).collect(),
        mods: mods.iter().map(|s| s.to_string()).collect(),
        builtin: true,
        created: 0,
    }
}

/// The four profiles every install has.
pub fn builtin() -> Vec<Profile> {
    vec![
        builtin_profile(
            "latest-2026",
            "2026 Latest",
            "26.1.2",
            4096,
            "balanced",
            &["fps", "coordinates", "keystrokes", "zoom", "minimap", "waypoints"],
            &["sodium", "lithium", "ferrite-core"],
        ),
        builtin_profile(
            "competitive-pvp",
            "Competitive PvP",
            "1.21.11",
            4096,
            "low-latency",
            &["fps", "cps", "keystrokes", "armor", "potions", "reach", "combo", "hitbox"],
            &["sodium", "lithium"],
        ),
        builtin_profile(
            "modded-performance",
            "Modded Performance",
            "1.20.4",
            8192,
            "aikar",
            &["fps", "coordinates", "minimap", "waypoints"],
            &["sodium", "lithium", "ferrite-core", "entityculling", "modernfix"],
        ),
        builtin_profile(
            "classic-pvp",
            "Classic PvP",
            "1.8.9",
            2048,
            "low-memory",
            &["fps", "cps", "keystrokes", "armor", "anim17", "combo"],
            &[],
        ),
    ]
}

fn file() -> PathBuf {
    paths::root().join("launch-profiles.json")
}

#[derive(Serialize, Deserialize, Default)]
struct ProfileFile {
    profiles: Vec<Profile>,
}

fn load_user() -> Vec<Profile> {
    store::read_json::<ProfileFile>(&file()).profiles
}

fn save_user(list: &[Profile]) -> Result<()> {
    store::write_json(
        &file(),
        &ProfileFile {
            profiles: list.to_vec(),
        },
    )
}

/// Built-ins first, then the user's own profiles in creation order.
pub fn list() -> Vec<Profile> {
    let mut all = builtin();
    let ids: Vec<String> = all.iter().map(|p| p.id.clone()).collect();
    all.extend(
        load_user()
            .into_iter()
            .filter(|p| !ids.contains(&p.id) && !p.builtin),
    );
    all
}

pub fn get(id: &str) -> Option<Profile> {
    list().into_iter().find(|p| p.id == id)
}

/// A valid id is lowercase ASCII letters, digits and dashes only: safe to use as a folder name.
pub fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && !id.starts_with('-')
        && id
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

fn valid_token(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 64
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
}

/// Clean a profile in place or say exactly what is wrong. RAM is clamped to 2–16 GB in 256 MB steps.
pub fn validate(p: &mut Profile) -> Result<()> {
    p.name = p.name.trim().to_string();
    if p.name.is_empty() || p.name.chars().count() > 40 || p.name.chars().any(|c| c.is_control()) {
        bail!("a profile name needs 1 to 40 visible characters");
    }
    p.mc_version = p.mc_version.trim().to_string();
    if !valid_token(&p.mc_version) || p.mc_version.starts_with('.') {
        bail!("`{}` is not a Minecraft version id", p.mc_version);
    }
    p.memory_mb = (p.memory_mb.clamp(MIN_RAM_MB, MAX_RAM_MB) / 256) * 256;
    if !JVM_PRESETS.contains(&p.jvm_preset.as_str()) {
        bail!("unknown JVM preset `{}`", p.jvm_preset);
    }
    for (what, list) in [("module", &mut p.modules), ("mod", &mut p.mods)] {
        if list.len() > MAX_LIST {
            bail!("too many {what}s in one profile");
        }
        if let Some(bad) = list.iter().find(|s| !valid_token(s)) {
            bail!("`{bad}` is not a valid {what} id");
        }
        list.sort();
        list.dedup();
    }
    Ok(())
}

fn unique_id(name: &str, taken: &[String]) -> String {
    let base: String = paths::slugify(name).chars().take(48).collect();
    let base = if valid_id(&base) { base } else { "profile".into() };
    if !taken.contains(&base) {
        return base;
    }
    (2..)
        .map(|n| format!("{base}-{n}"))
        .find(|c| !taken.contains(c))
        .unwrap_or(base)
}

fn all_ids() -> Vec<String> {
    list().into_iter().map(|p| p.id).collect()
}

/// Create (empty `id`) or update a user profile. Built-in profiles cannot be overwritten.
pub fn save(mut p: Profile) -> Result<Profile> {
    validate(&mut p)?;
    if builtin().iter().any(|b| b.id == p.id) {
        bail!("built-in profiles are read-only: clone it to make your own");
    }
    let mut user = load_user();
    p.builtin = false;
    if p.id.is_empty() {
        p.id = unique_id(&p.name, &all_ids());
        p.created = store::now_unix();
        user.push(p.clone());
    } else {
        if !valid_id(&p.id) {
            bail!("bad profile id");
        }
        let Some(slot) = user.iter_mut().find(|x| x.id == p.id) else {
            bail!("no profile `{}`", p.id);
        };
        p.created = slot.created;
        *slot = p.clone();
    }
    save_user(&user)?;
    Ok(p)
}

/// Copy any profile (built-in or not) under a new name: `Name copy`, `Name copy 2`, ...
pub fn clone_profile(id: &str) -> Result<Profile> {
    let src = get(id).with_context(|| format!("no profile `{id}`"))?;
    let names: Vec<String> = list().into_iter().map(|p| p.name).collect();
    let mut name = format!("{} copy", src.name);
    let mut n = 2;
    while names.contains(&name) {
        name = format!("{} copy {n}", src.name);
        n += 1;
    }
    save(Profile {
        id: String::new(),
        name,
        builtin: false,
        ..src
    })
}

pub fn delete(id: &str) -> Result<()> {
    if builtin().iter().any(|b| b.id == id) {
        bail!("built-in profiles cannot be deleted");
    }
    let mut user = load_user();
    let before = user.len();
    user.retain(|p| p.id != id);
    if user.len() == before {
        bail!("no profile `{id}`");
    }
    save_user(&user)
}

/// Pretty JSON for sharing one profile.
pub fn export_json(id: &str) -> Result<String> {
    let mut p = get(id).with_context(|| format!("no profile `{id}`"))?;
    p.builtin = false;
    p.id.clear();
    p.created = 0;
    let wrapped = serde_json::json!({ "luminosProfile": 1, "profile": p });
    Ok(serde_json::to_string_pretty(&wrapped)?)
}

/// Import JSON made by [`export_json`] (or a bare profile object). Always becomes a new, non-built-in profile.
pub fn import_json(text: &str) -> Result<Profile> {
    if text.len() > MAX_IMPORT_BYTES {
        bail!("that file is too big to be a profile");
    }
    let v: serde_json::Value = serde_json::from_str(text).context("not valid JSON")?;
    let inner = v.get("profile").cloned().unwrap_or(v);
    let mut p: Profile = serde_json::from_value(inner).context("not a Luminos profile")?;
    p.id.clear();
    p.builtin = false;
    validate(&mut p)?;
    save(p)
}

/// The profile's own game folder (`<root>/profiles/<id>`), created on demand. The id is checked first, so a hostile id
/// can never escape the profiles directory.
pub fn instance_dir(id: &str) -> Result<PathBuf> {
    if !valid_id(id) || get(id).is_none() {
        bail!("no profile `{id}`");
    }
    let dir = paths::root().join("profiles").join(id);
    std::fs::create_dir_all(&dir).with_context(|| format!("creating {}", dir.display()))?;
    Ok(dir)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn home() -> (std::sync::MutexGuard<'static, ()>, PathBuf) {
        let g = paths::test_home_lock();
        let d = std::env::temp_dir().join(format!(
            "luminos-prof-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|t| t.as_nanos())
                .unwrap_or(0)
        ));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        std::env::set_var("LUMINOS_HOME", &d);
        (g, d)
    }

    fn sample(name: &str) -> Profile {
        Profile {
            name: name.into(),
            mc_version: "1.21.4".into(),
            memory_mb: 6000,
            jvm_preset: "aikar".into(),
            modules: vec!["fps".into(), "cps".into(), "fps".into()],
            mods: vec!["sodium".into()],
            ..Profile::default()
        }
    }

    #[test]
    fn four_builtin_profiles_with_the_documented_versions() {
        let b = builtin();
        let v: Vec<_> = b.iter().map(|p| p.mc_version.as_str()).collect();
        assert_eq!(v, ["26.1.2", "1.21.11", "1.20.4", "1.8.9"]);
        assert!(b.iter().all(|p| p.builtin && valid_id(&p.id)));
        assert!(b
            .iter()
            .all(|p| (MIN_RAM_MB..=MAX_RAM_MB).contains(&p.memory_mb)));
        assert!(b.iter().all(|p| JVM_PRESETS.contains(&p.jvm_preset.as_str())));
    }

    #[test]
    fn validation_clamps_ram_dedups_and_rejects_bad_input() {
        let mut p = sample("x");
        p.memory_mb = 999_999;
        validate(&mut p).unwrap();
        assert_eq!(p.memory_mb, MAX_RAM_MB);
        p.memory_mb = 100;
        validate(&mut p).unwrap();
        assert_eq!(p.memory_mb, MIN_RAM_MB);
        assert_eq!(p.modules, ["cps", "fps"]);
        for bad in [
            Profile { name: "  ".into(), ..sample("a") },
            Profile { mc_version: "../..".into(), ..sample("a") },
            Profile { jvm_preset: "yolo".into(), ..sample("a") },
            Profile { mods: vec!["a b".into()], ..sample("a") },
        ] {
            assert!(validate(&mut bad.clone()).is_err());
        }
    }

    #[test]
    fn create_update_clone_delete_roundtrip_on_disk() {
        let (_g, d) = home();
        assert_eq!(list().len(), 4);
        let a = save(sample("My Duels")).unwrap();
        assert_eq!(a.id, "my-duels");
        assert_eq!(a.memory_mb, 5888);
        let b = save(sample("My Duels")).unwrap();
        assert_eq!(b.id, "my-duels-2");
        let mut edited = a.clone();
        edited.mc_version = "1.21.11".into();
        assert_eq!(save(edited).unwrap().mc_version, "1.21.11");
        assert_eq!(get("my-duels").unwrap().mc_version, "1.21.11");
        let c = clone_profile("competitive-pvp").unwrap();
        assert_eq!(c.name, "Competitive PvP copy");
        assert!(!c.builtin);
        assert_eq!(
            clone_profile("competitive-pvp").unwrap().name,
            "Competitive PvP copy 2"
        );
        assert_eq!(list().len(), 4 + 4);
        delete("my-duels-2").unwrap();
        assert!(get("my-duels-2").is_none());
        assert!(delete("my-duels-2").is_err());
        let _ = std::fs::remove_dir_all(d);
    }

    #[test]
    fn builtin_profiles_are_read_only() {
        let (_g, d) = home();
        let mut p = builtin().remove(0);
        p.name = "Hacked".into();
        assert!(save(p).is_err());
        assert!(delete("classic-pvp").is_err());
        let _ = std::fs::remove_dir_all(d);
    }

    #[test]
    fn export_then_import_makes_a_fresh_profile() {
        let (_g, d) = home();
        let a = save(sample("Share me")).unwrap();
        let json = export_json(&a.id).unwrap();
        assert!(json.contains("luminosProfile"));
        let b = import_json(&json).unwrap();
        assert_ne!(a.id, b.id);
        assert_eq!(b.mc_version, "1.21.4");
        assert_eq!(b.mods, vec!["sodium".to_string()]);
        assert!(!b.builtin);
        // a hostile file cannot claim to be built-in, pick an id, or smuggle a path
        let evil = r#"{"id":"classic-pvp","name":"E","mcVersion":"1.21.4","builtin":true,"mods":["../../x"]}"#;
        assert!(import_json(evil).is_err());
        let ok = r#"{"id":"classic-pvp","name":"E","mcVersion":"1.21.4","builtin":true}"#;
        let e = import_json(ok).unwrap();
        assert!(!e.builtin && e.id != "classic-pvp");
        assert!(import_json("not json").is_err());
        assert!(import_json(&"x".repeat(MAX_IMPORT_BYTES + 1)).is_err());
        let _ = std::fs::remove_dir_all(d);
    }

    #[test]
    fn instance_dir_is_inside_the_profiles_folder_and_refuses_traversal() {
        let (_g, d) = home();
        let p = instance_dir("latest-2026").unwrap();
        assert!(p.is_dir() && p.starts_with(d.join("profiles")));
        assert!(instance_dir("../etc").is_err());
        assert!(instance_dir("nope").is_err());
        let _ = std::fs::remove_dir_all(d);
    }

    #[test]
    fn jvm_presets_all_resolve_and_avoid_removed_flags() {
        for p in JVM_PRESETS {
            let a = jvm_args(p);
            assert!(a.starts_with("-XX:"), "{p}");
            assert!(!a.contains("ZGenerational"), "{p}");
        }
    }
}
