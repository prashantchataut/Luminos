//! Profiles: one named setup that decides which Minecraft version starts, with how much RAM, which JVM flags,
//! which built-in client modules and which extra Modrinth mods.
//!
//! A profile is deliberately *not* a second instance store. `luminos-core::instances` already owns isolated game
//! folders; a profile points at one (`instance_id`) and carries the launch decisions that used to be scattered over
//! three settings files. Import/export is plain JSON so a profile can be shared, and a bad file can be rejected
//! before it ever reaches a launch.
use crate::{instances::Loader, jvmflags::FlagPreset, paths, store};
use anyhow::{bail, Context, Result};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

/// RAM a profile may ask for, in MiB. The launch-time clamp (`memguard`) still caps the real heap at ~55% of free
/// memory, so a high value here can never stop the game from starting.
pub const RAM_MIN_MB: u32 = 2048;
pub const RAM_MAX_MB: u32 = 16384;
/// The 2 GB–16 GB slider in 512 MB steps.
pub const RAM_STEP_MB: u32 = 512;

/// A built-in profile, so a fresh install already has somewhere to launch from.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Builtin {
    pub id: &'static str,
    pub name: &'static str,
    pub description: &'static str,
    pub mc_version: &'static str,
    pub memory_mb: u32,
    pub preset: FlagPreset,
    /// Client module ids switched on for this profile (see `app/src/data/modules.ts`).
    pub modules: &'static [&'static str],
    /// Modrinth slugs installed on top of the Luminos Client stack.
    pub mods: &'static [&'static str],
    pub color: u8,
}

// Module ids must exist in `app/src/data/modules.ts`: a profile that names an unknown module would switch nothing
// on and fail silently, which is exactly the kind of quiet lie this project does not ship.
const PVP_MODULES: &[&str] = &[
    "keystrokes", "cps", "fps", "ping", "armor", "potions", "combo", "reach", "togglesprint", "zoom",
    "lowfire", "crosshair", "blockoverlay", "hurtcam", "clearfog",
];
const MODDED_MODULES: &[&str] = &[
    "fps", "coordinates", "minimap", "waypoints", "armor", "potions", "chatting", "freelook", "togglesprint",
];
const LATEST_MODULES: &[&str] = &["fps", "ping", "coordinates", "minimap", "armor", "potions", "togglesprint", "zoom"];
const CLASSIC_MODULES: &[&str] = &["keystrokes", "cps", "fps", "armor", "togglesprint", "crosshair"];

/// `2026 Latest` follows the newest release; the rest pin a version on purpose.
pub const BUILTINS: &[Builtin] = &[
    Builtin {
        id: "latest-2026",
        name: "2026 Latest",
        description: "The newest Minecraft release with the full Luminos performance stack.",
        mc_version: "26.1.2",
        memory_mb: 4096,
        preset: FlagPreset::Balanced,
        modules: LATEST_MODULES,
        mods: &[],
        color: 0,
    },
    Builtin {
        id: "competitive-pvp",
        name: "Competitive PvP",
        description: "1.21.11 with combat HUD on, visual noise off and the shortest GC pauses.",
        mc_version: "1.21.11",
        memory_mb: 3072,
        preset: FlagPreset::Competitive,
        modules: PVP_MODULES,
        mods: &["zoomify"],
        color: 1,
    },
    Builtin {
        id: "modded-performance",
        name: "Modded Performance",
        description: "1.20.4 with a large heap and a big young generation for heavy mod packs.",
        mc_version: "1.20.4",
        memory_mb: 8192,
        preset: FlagPreset::Heavy,
        modules: MODDED_MODULES,
        mods: &["ferrite-core", "moreculling"],
        color: 2,
    },
    Builtin {
        id: "classic-pvp",
        name: "Classic PvP",
        description: "1.8.9 fought on Java 8. Luminos cannot start it yet: Fabric Loader needs 1.14 or newer.",
        mc_version: "1.8.9",
        memory_mb: 2048,
        preset: FlagPreset::Competitive,
        modules: CLASSIC_MODULES,
        mods: &[],
        color: 3,
    },
];

/// One profile. Every field has a default so an older or hand-edited file still loads.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(default)]
pub struct Profile {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    /// The Minecraft release this profile starts.
    pub mc_version: String,
    /// Loader for the instance this profile resolves to.
    pub loader: Loader,
    /// Pinned Fabric Loader version; `None` means "the newest the engine picks".
    pub loader_version: Option<String>,
    /// Max heap in MiB, clamped to [`RAM_MIN_MB`]..=[`RAM_MAX_MB`].
    pub memory_mb: u32,
    pub preset: FlagPreset,
    /// Custom JVM flags. When non-empty they replace the preset's flags (see `jvmflags::resolve`).
    pub jvm_args: String,
    /// Client module ids switched on for this profile.
    pub modules: Vec<String>,
    /// Modrinth slugs installed on top of the Luminos Client stack.
    pub mods: Vec<String>,
    /// Set when the profile was created from a built-in.
    pub based_on: Option<String>,
    /// The instance this profile last launched, once one exists on disk.
    pub instance_id: Option<String>,
    pub color: u8,
    pub created: i64,
    pub last_played: Option<i64>,
    pub favorite: bool,
}

impl Default for FlagPreset {
    fn default() -> Self {
        FlagPreset::Balanced
    }
}

impl Default for Profile {
    fn default() -> Self {
        Self {
            id: String::new(),
            name: String::new(),
            description: String::new(),
            mc_version: String::new(),
            loader: Loader::Fabric,
            loader_version: None,
            memory_mb: 4096,
            preset: FlagPreset::Balanced,
            jvm_args: String::new(),
            modules: Vec::new(),
            mods: Vec::new(),
            based_on: None,
            instance_id: None,
            color: 0,
            created: 0,
            last_played: None,
            favorite: false,
        }
    }
}

impl Profile {
    /// A profile built from one of [`BUILTINS`], ready to be saved.
    pub fn from_builtin(b: &Builtin, now: i64) -> Profile {
        Profile {
            id: b.id.to_string(),
            name: b.name.to_string(),
            description: b.description.to_string(),
            mc_version: b.mc_version.to_string(),
            memory_mb: b.memory_mb,
            preset: b.preset,
            modules: b.modules.iter().map(|m| m.to_string()).collect(),
            mods: b.mods.iter().map(|m| m.to_string()).collect(),
            based_on: Some(b.id.to_string()),
            color: b.color,
            created: now,
            ..Default::default()
        }
    }

    /// Run the field rules in one place, so nothing that a launch depends on can be out of range.
    pub fn normalize(&mut self, fallback_version: &str) {
        self.name = self.name.trim().to_string();
        if self.name.is_empty() {
            self.name = "Untitled profile".to_string();
        }
        let v = self.mc_version.trim().to_string();
        self.mc_version = if v.is_empty() { fallback_version.to_string() } else { v };
        self.memory_mb = clamp_ram(self.memory_mb);
        self.modules.retain(|m| !m.trim().is_empty());
        self.modules.sort();
        self.modules.dedup();
        self.mods.retain(|m| !m.trim().is_empty());
        self.mods.sort();
        self.mods.dedup();
        if self.preset == FlagPreset::Custom && self.jvm_args.trim().is_empty() {
            // "Custom" with nothing pasted is just the balanced default.
            self.preset = FlagPreset::Balanced;
        }
        self.jvm_args = self.jvm_args.trim().to_string();
    }

    /// The flags this profile hands to the instance it launches.
    ///
    /// The launcher-wide JVM setting is deliberately *not* consulted here: the profile is the single source of truth
    /// for the launch it starts (`launch::build_command_ext` appends the launcher setting afterwards), so applying a
    /// profile never needs to know which global switch is currently set.
    pub fn flag_set(&self) -> String {
        crate::jvmflags::resolve(&self.jvm_args, self.preset, "", 21)
    }

    /// The profile's own flags, resolved against the launcher setting for the Java it will run on.
    pub fn flags(&self, setting: &str, java_major: u32) -> String {
        crate::jvmflags::resolve(&self.jvm_args, self.preset, setting, java_major)
    }

    /// The RAM slider value nearest to `memory_mb` inside the allowed range.
    pub fn ram_step(&self) -> u32 {
        clamp_ram(self.memory_mb)
    }
}

/// Clamp to 2 GB–16 GB and round to the nearest 512 MB step, never under [`RAM_MIN_MB`].
pub fn clamp_ram(mb: u32) -> u32 {
    let mb = mb.clamp(RAM_MIN_MB, RAM_MAX_MB);
    let steps = ((mb - RAM_MIN_MB) as f32 / RAM_STEP_MB as f32).round() as u32;
    (RAM_MIN_MB + steps * RAM_STEP_MB).clamp(RAM_MIN_MB, RAM_MAX_MB)
}

fn file() -> PathBuf {
    paths::root().join("profiles.json")
}

/// Where the profiles live, for the "Export / Import" dialog to show.
pub fn file_path() -> PathBuf {
    file()
}

#[derive(Serialize, Deserialize, Default)]
#[serde(default)]
struct ProfileFile {
    profiles: Vec<Profile>,
    active: Option<String>,
    /// False until the built-ins have been seeded once, so a player who deletes them keeps them deleted.
    seeded: bool,
}

/// The whole profile file: what the launcher shows, plus which one is active.
#[derive(Serialize, Deserialize, Default)]
#[serde(default)]
pub struct ProfileStore {
    pub profiles: Vec<Profile>,
    pub active: Option<String>,
    pub seeded: bool,
}

impl ProfileStore {
    /// Read the store, seeding the four built-in profiles the first time only.
    pub fn load(fallback_version: &str) -> ProfileStore {
        let mut s: ProfileStore = {
            let f: ProfileFile = store::read_json(&file());
            ProfileStore { profiles: f.profiles, active: f.active, seeded: f.seeded }
        };
        if !s.seeded {
            let now = store::now_unix();
            for b in BUILTINS {
                if !s.profiles.iter().any(|p| p.id == b.id) {
                    s.profiles.push(Profile::from_builtin(b, now));
                }
            }
            s.seeded = true;
            s.active = s
                .active
                .or_else(|| s.profiles.first().map(|p| p.id.clone()));
        }
        for p in &mut s.profiles {
            p.normalize(fallback_version);
        }
        if s.active.as_ref().is_some_and(|a| !s.profiles.iter().any(|p| &p.id == a)) {
            s.active = s.profiles.first().map(|p| p.id.clone());
        }
        s.sort();
        s
    }

    fn sort(&mut self) {
        self.profiles.sort_by(|a, b| {
            b.favorite
                .cmp(&a.favorite)
                .then(b.last_played.unwrap_or(0).cmp(&a.last_played.unwrap_or(0)))
                .then(a.name.to_lowercase().cmp(&b.name.to_lowercase()))
        });
    }

    pub fn save(&self) -> Result<()> {
        store::write_json(
            &file(),
            &ProfileFile {
                profiles: self.profiles.clone(),
                active: self.active.clone(),
                seeded: true,
            },
        )
    }

    pub fn get(&self, id: &str) -> Option<&Profile> {
        self.profiles.iter().find(|p| p.id == id)
    }

    pub fn get_mut(&mut self, id: &str) -> Option<&mut Profile> {
        self.profiles.iter_mut().find(|p| p.id == id)
    }

    /// The active profile, falling back to the first one so a launch always has a target.
    pub fn current(&self) -> Option<&Profile> {
        self.active
            .as_deref()
            .and_then(|id| self.get(id))
            .or_else(|| self.profiles.first())
    }

    fn unique_id(&self, base: &str) -> String {
        let base = if base.is_empty() { "profile".to_string() } else { base.to_string() };
        let mut id = base.clone();
        let mut n = 2;
        while self.profiles.iter().any(|p| p.id == id) {
            id = format!("{base}-{n}");
            n += 1;
        }
        id
    }

    /// Add a profile, giving it a unique id, and return that id.
    pub fn add(&mut self, mut p: Profile, fallback_version: &str) -> String {
        p.normalize(fallback_version);
        // The id comes from whatever the caller proposed, else from the name: `Profile / "My setup"` is readable on
        // disk and in the URL-free settings file, and `unique_id` keeps two profiles with the same name apart.
        let base = paths::slugify(&p.id);
        let base = if base.is_empty() { paths::slugify(&p.name) } else { base };
        p.id = self.unique_id(&base);
        if p.created == 0 {
            p.created = store::now_unix();
        }
        let id = p.id.clone();
        self.profiles.push(p);
        self.sort();
        id
    }

    /// Replace a profile by id (its id and creation time are kept).
    pub fn update(&mut self, mut p: Profile, fallback_version: &str) -> Result<()> {
        let id = p.id.clone();
        let Some(old) = self.get(&id) else {
            bail!("No profile with id {id}");
        };
        p.created = if old.created == 0 { store::now_unix() } else { old.created };
        p.last_played = old.last_played;
        p.normalize(fallback_version);
        let Some(slot) = self.get_mut(&id) else {
            bail!("No profile with id {id}");
        };
        *slot = p;
        self.sort();
        Ok(())
    }

    /// Copy a profile under a new name ("Clone profile"). The copy keeps the version, RAM, flags, modules and mods.
    pub fn clone_profile(&mut self, id: &str, fallback_version: &str) -> Result<String> {
        let Some(src) = self.get(id).cloned() else {
            bail!("No profile with id {id}");
        };
        let mut copy = src.clone();
        copy.name = format!("{} (copy)", src.name);
        copy.id = paths::slugify(&copy.name);
        copy.based_on = Some(src.id.clone());
        copy.instance_id = None;
        copy.last_played = None;
        copy.favorite = false;
        copy.created = store::now_unix();
        Ok(self.add(copy, fallback_version))
    }

    pub fn delete(&mut self, id: &str) -> Result<()> {
        let before = self.profiles.len();
        self.profiles.retain(|p| p.id != id);
        if self.profiles.len() == before {
            bail!("No profile with id {id}");
        }
        if self.active.as_deref() == Some(id) {
            self.active = self.profiles.first().map(|p| p.id.clone());
        }
        Ok(())
    }

    pub fn set_active(&mut self, id: &str) -> Result<()> {
        if self.get(id).is_none() {
            bail!("No profile with id {id}");
        }
        self.active = Some(id.to_string());
        Ok(())
    }

    pub fn touch(&mut self, id: &str) {
        if let Some(p) = self.get_mut(id) {
            p.last_played = Some(store::now_unix());
        }
    }
}

/// `export` writes one profile as indented JSON; the result is the same shape `import` accepts, so a profile can be
/// mailed to a friend or kept in a repository.
pub fn export_json(p: &Profile) -> Result<String> {
    Ok(serde_json::to_string_pretty(p)? + "\n")
}

/// Read a profile from JSON. Leftover keys are ignored (serde's default), but a file that is not a profile is refused,
/// and the fields a launch depends on are repaired rather than trusted.
pub fn import_json(text: &str, fallback_version: &str) -> Result<Profile> {
    let trimmed = text.trim();
    if !trimmed.starts_with('{') {
        bail!("That file is not a Luminos profile: it should be a JSON object.");
    }
    let mut p: Profile = serde_json::from_str(trimmed).context("reading the profile JSON")?;
    if p.name.trim().is_empty() && p.mc_version.trim().is_empty() {
        bail!("That JSON has neither a name nor a Minecraft version, so it is not a Luminos profile.");
    }
    if p.mc_version.trim().is_empty() {
        bail!("That profile does not say which Minecraft version to start.");
    }
    p.normalize(fallback_version);
    p.instance_id = None;
    Ok(p)
}

/// 1 GB–16 GB as the launcher prints it.
pub fn gb_label(mb: u32) -> String {
    let gb = clamp_ram(mb) as f32 / 1024.0;
    if (gb - gb.round()).abs() < f32::EPSILON {
        format!("{} GB", gb.round() as u32)
    } else {
        format!("{gb:.1} GB")
    }
}

/// Write a profile to `path` (used by the "Export profile" button and by tests).
pub fn export_to(p: &Profile, path: &Path) -> Result<()> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::write(path, export_json(p)?).with_context(|| format!("writing {}", path.display()))
}

/// Read a profile back from `path`.
pub fn import_from(path: &Path, fallback_version: &str) -> Result<Profile> {
    let text = std::fs::read_to_string(path).with_context(|| format!("reading {}", path.display()))?;
    import_json(&text, fallback_version)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Every test writes into its own LUMINOS_HOME so the real launcher data is never touched.
    /// The returned guard holds the crate-wide lock, because `LUMINOS_HOME` is process global.
    fn home(tag: &str) -> (std::sync::MutexGuard<'static, ()>, PathBuf) {
        let g = crate::paths::test_home_lock();
        let dir = std::env::temp_dir().join(format!("luminos-profiles-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::env::set_var("LUMINOS_HOME", &dir);
        (g, dir)
    }

    #[test]
    fn seeds_the_builtin_profiles_once() {
        let (_g, dir) = home("seed");
        let s = ProfileStore::load("26.1.2");
        assert_eq!(s.profiles.len(), BUILTINS.len(), "{:?}", s.profiles.iter().map(|p| &p.id).collect::<Vec<_>>());
        assert!(s.seeded);
        let active = s.current().expect("an active profile");
        // The built-ins keep the versions the brief asks for.
        for want in ["26.1.2", "1.21.11", "1.20.4", "1.8.9"] {
            assert!(s.profiles.iter().any(|p| p.mc_version == want), "missing {want}");
        }
        assert!(!active.name.is_empty());
        s.save().unwrap();
        // Deleting a built-in sticks: the next load does not re-seed it.
        let mut s2 = ProfileStore::load("26.1.2");
        s2.delete("classic-pvp").unwrap();
        s2.save().unwrap();
        let s3 = ProfileStore::load("26.1.2");
        assert!(s3.get("classic-pvp").is_none(), "a deleted built-in came back");
        assert_eq!(s3.active.as_deref(), Some("latest-2026"));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn ram_is_clamped_to_the_2_to_16_gb_slider() {
        assert_eq!(clamp_ram(0), RAM_MIN_MB);
        assert_eq!(clamp_ram(1024), RAM_MIN_MB);
        assert_eq!(clamp_ram(4096), 4096);
        assert_eq!(clamp_ram(8192), 8192);
        assert_eq!(clamp_ram(99999), RAM_MAX_MB);
        // 3000 rounds to the nearest 512 MB step above 2 GB.
        assert_eq!(clamp_ram(3000), 3072);
        assert_eq!(gb_label(2048), "2 GB");
        assert_eq!(gb_label(16384), "16 GB");
    }

    #[test]
    fn clone_copies_every_deciding_field_and_keeps_ids_unique() {
        let (_g, dir) = home("clone");
        let mut s = ProfileStore::load("26.1.2");
        let src = s.get("competitive-pvp").cloned().unwrap();
        let id = s.clone_profile(&src.id, "26.1.2").unwrap();
        let copy = s.get(&id).unwrap();
        assert_eq!(copy.mc_version, src.mc_version);
        assert_eq!(copy.memory_mb, src.memory_mb);
        assert_eq!(copy.preset, src.preset);
        assert_eq!(copy.modules, src.modules);
        assert_eq!(copy.mods, src.mods);
        assert_eq!(copy.name, "Competitive PvP (copy)");
        // A second clone of the same profile still gets its own id.
        let id2 = s.clone_profile(&src.id, "26.1.2").unwrap();
        assert_ne!(id, id2);
        assert_eq!(s.profiles.len(), BUILTINS.len() + 2);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn export_then_import_round_trips() {
        let (_g, dir) = home("io");
        let s = ProfileStore::load("26.1.2");
        let src = s.get("modded-performance").unwrap().clone();
        let text = export_json(&src).unwrap();
        assert!(text.starts_with('{') && text.contains("\"modded-performance\""));
        let mut back = import_json(&text, "26.1.2").unwrap();
        assert_eq!(back.mc_version, src.mc_version);
        assert_eq!(back.memory_mb, src.memory_mb);
        assert_eq!(back.mods, src.mods);
        assert_eq!(back.modules, src.modules);
        // Import never carries a foreign instance id onto this machine.
        back.instance_id = Some("../../etc".into());
        let again = import_json(&export_json(&back).unwrap(), "26.1.2").unwrap();
        assert!(again.instance_id.is_none());
        let path = dir.join("out").join("pvp.json");
        export_to(&src, &path).unwrap();
        let from_disk = import_from(&path, "26.1.2").unwrap();
        assert_eq!(from_disk.name, src.name);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn junk_and_hostile_imports_are_refused() {
        for bad in [
            "",
            "not json",
            "[]",
            r#"{"name":"x"}"#,
            r#"{"name":"Only a name, no version"}"#,
            r#"{"mc_version":"1.20.4","memory_mb":99999999999999999999}"#,
        ] {
            assert!(import_json(bad, "26.1.2").is_err(), "should refuse {bad}");
        }
        // A wrong type for a known field is caught, not silently coerced.
        assert!(import_json(r#"{"name":"n","mc_version":"1.20.4","memory_mb":"lots"}"#, "26.1.2").is_err());
        // Out-of-range values are repaired on import instead of refusing an otherwise usable profile.
        let p = import_json(r#"{"name":"tiny","mc_version":"1.20.4","memory_mb":64}"#, "26.1.2").unwrap();
        assert_eq!(p.memory_mb, RAM_MIN_MB);
    }

    #[test]
    fn update_and_delete_keep_the_store_consistent() {
        let (_g, dir) = home("edit");
        let mut s = ProfileStore::load("26.1.2");
        let mut p = s.get("latest-2026").cloned().unwrap();
        p.name = "My main".into();
        p.memory_mb = 6144;
        p.mods = vec!["sodium".into(), "sodium".into()];
        s.update(p, "26.1.2").unwrap();
        let back = s.get("latest-2026").unwrap();
        assert_eq!(back.name, "My main");
        assert_eq!(back.memory_mb, 6144);
        assert_eq!(back.mods, vec!["sodium".to_string()], "duplicates are removed");
        // Deleting the active profile moves the active mark to another one.
        s.set_active("latest-2026").unwrap();
        s.delete("latest-2026").unwrap();
        assert!(s.active.is_some() && s.get(s.active.as_deref().unwrap()).is_some());
        assert!(matches!(s.delete("latest-2026"), Err(_)));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_profile_resolves_its_own_flags_first() {
        let (_g, dir) = home("flags");
        let mut s = ProfileStore::load("26.1.2");
        let mut p = s.get("competitive-pvp").cloned().unwrap();
        // The preset reaches the JVM when the profile has no custom flags.
        let f = p.flags("", 21);
        assert!(f.contains("MaxGCPauseMillis=25"), "{f}");
        // Custom flags win, and AlwaysPreTouch is dropped on the way.
        p.preset = FlagPreset::Custom;
        p.jvm_args = "-XX:+AlwaysPreTouch -Dluminos.test=1".into();
        let f = p.flags("", 21);
        assert_eq!(f, "-Dluminos.test=1");
        let _ = std::fs::remove_dir_all(dir);
    }
}
