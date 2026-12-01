//! Warm-launch support and mods-folder hygiene.
//!
//! * `.luminos-verified-<mc>.json`: written once the client jar, libraries, assets and the loader profile have been verified on disk.
//!   A warm launch compares a fingerprint of the expected file list with the marker and only `stat`s each file (no hashing, no network),
//!   so the work before the JVM is spawned stays far below a second.
//! * [`quarantine_conflicting`]: third-party jars that older Luminos builds dumped into `mods/` on every launch (CustomSkinLoader, AppleSkin,
//!   MoreCulling, Reese's Sodium Options, Sodium Extra, YACL) are moved into `mods/.luminos-quarantine/`. They were the cause of the
//!   missing-refmap warnings and the `mezz/jei/fabric/platform/RenderHelper` mixin crash. Nothing is deleted; the player can move a jar back.
use crate::{paths, store};
use serde::{Deserialize, Serialize};
use std::{
    fs, io,
    path::{Path, PathBuf},
};

/// Lowercase name fragments of jars that must never be auto-bundled and are quarantined when found by the launch-time cleanup.
pub const CONFLICTING: &[&str] = &[
    "customskinloader",
    "appleskin",
    "moreculling",
    "reeses-sodium-options",
    "reeses_sodium_options",
    "sodium-extra",
    "sodium_extra",
    "yet_another_config_lib",
    "yet-another-config-lib",
    "yacl",
];

pub const QUARANTINE_DIR: &str = ".luminos-quarantine";

fn is_conflicting(file_name: &str) -> bool {
    let n = file_name.to_ascii_lowercase();
    (n.ends_with(".jar") || n.ends_with(".jar.disabled")) && CONFLICTING.iter().any(|k| n.contains(k))
}

/// Move every known conflicting jar out of `mods` into `mods/.luminos-quarantine`. Returns the names moved. A missing folder is fine.
pub fn quarantine_conflicting(mods: &Path) -> io::Result<Vec<String>> {
    let mut moved = vec![];
    let rd = match fs::read_dir(mods) {
        Ok(r) => r,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(moved),
        Err(e) => return Err(e),
    };
    let q = mods.join(QUARANTINE_DIR);
    for e in rd.flatten() {
        let name = e.file_name().to_string_lossy().to_string();
        if !e.path().is_file() || !is_conflicting(&name) {
            continue;
        }
        fs::create_dir_all(&q)?;
        let mut to = q.join(&name);
        if to.exists() {
            to = q.join(format!("{}-{}", store::now_unix(), name));
        }
        if fs::rename(e.path(), &to).is_err() {
            fs::copy(e.path(), &to)?;
            fs::remove_file(e.path())?;
        }
        moved.push(name);
    }
    moved.sort();
    Ok(moved)
}

/// Run [`quarantine_conflicting`] on every instance (used once when the launcher starts). Never fails: returns how many jars moved.
pub fn quarantine_all_instances() -> usize {
    crate::instances::list()
        .iter()
        .map(|i| quarantine_conflicting(&i.game_dir().join("mods")).map(|v| v.len()).unwrap_or(0))
        .sum()
}

// ------------------------------------------------------------------ verified marker

#[derive(Serialize, Deserialize, Default, Clone, Debug, PartialEq, Eq)]
#[serde(default)]
pub struct Marker {
    pub mc: String,
    pub loader: String,
    pub loader_version: String,
    pub files: usize,
    pub fingerprint: String,
    pub written: i64,
}

pub fn marker_path(mc: &str) -> PathBuf {
    let safe: String = mc.chars().map(|c| if c.is_ascii_alphanumeric() || c == '.' || c == '-' { c } else { '_' }).collect();
    paths::root().join(format!(".luminos-verified-{safe}.json"))
}

pub fn read_marker(mc: &str) -> Option<Marker> {
    let b = fs::read(marker_path(mc)).ok()?;
    serde_json::from_slice(&b).ok().filter(|m: &Marker| m.mc == mc)
}

/// FNV-1a over the file list (stable across Rust versions, unlike `DefaultHasher`).
pub fn fingerprint<'a>(paths: impl IntoIterator<Item = &'a Path>) -> String {
    let mut h: u64 = 0xcbf29ce484222325;
    for p in paths {
        for b in p.to_string_lossy().as_bytes() {
            h ^= *b as u64;
            h = h.wrapping_mul(0x100000001b3);
        }
        h ^= 0xff;
        h = h.wrapping_mul(0x100000001b3);
    }
    format!("{h:016x}")
}

/// Cheap warm check: the marker matches this exact file list and every file still exists. Only `stat` calls, no hashing, no network.
pub fn is_warm(mc: &str, loader: &str, files: &[PathBuf]) -> bool {
    let Some(m) = read_marker(mc) else { return false };
    m.loader == loader && m.files == files.len() && m.fingerprint == fingerprint(files.iter().map(|p| p.as_path())) && files.iter().all(|p| p.is_file())
}

pub fn write_marker(mc: &str, loader: &str, loader_version: &str, files: &[PathBuf]) {
    let m = Marker {
        mc: mc.to_string(),
        loader: loader.to_string(),
        loader_version: loader_version.to_string(),
        files: files.len(),
        fingerprint: fingerprint(files.iter().map(|p| p.as_path())),
        written: store::now_unix(),
    };
    let _ = store::write_json(&marker_path(mc), &m);
}

/// The loader version recorded by the last verified launch, so a warm launch does not ask Fabric/Quilt meta for "latest" again.
pub fn pinned_loader_version(mc: &str, loader: &str) -> Option<String> {
    read_marker(mc).filter(|m| m.loader == loader && !m.loader_version.is_empty()).map(|m| m.loader_version)
}

/// `fabric-loader-0.20.1-1.21.4` -> `0.20.1`
pub fn loader_version_from_id(id: &str, mc: &str) -> Option<String> {
    let rest = id.split("-loader-").nth(1)?;
    Some(rest.strip_suffix(&format!("-{mc}")).unwrap_or(rest).to_string()).filter(|s| !s.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("luminos-fast-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn broken_auto_dumped_mods_are_quarantined_and_good_ones_stay() {
        let mods = tmp("quarantine");
        for n in [
            "CustomSkinLoader_Fabric-14.27.jar",
            "appleskin-fabric-mc1.21-3.0.6.jar",
            "moreculling-fabric-1.21.4-1.4.0.jar",
            "reeses-sodium-options-fabric-1.8.1.jar",
            "sodium-extra-fabric-0.6.0.jar",
            "yet_another_config_lib_v3-3.6.2.jar",
            "sodium-fabric-0.6.0.jar",
            "lithium-fabric-0.14.jar",
            "fabric-api-0.119.jar",
        ] {
            fs::write(mods.join(n), b"x").unwrap();
        }
        let moved = quarantine_conflicting(&mods).unwrap();
        assert_eq!(moved.len(), 6, "{moved:?}");
        assert!(mods.join("sodium-fabric-0.6.0.jar").exists() && mods.join("lithium-fabric-0.14.jar").exists());
        assert!(mods.join("fabric-api-0.119.jar").exists());
        assert!(!mods.join("CustomSkinLoader_Fabric-14.27.jar").exists());
        assert!(mods.join(QUARANTINE_DIR).join("appleskin-fabric-mc1.21-3.0.6.jar").exists());
        assert!(quarantine_conflicting(&mods).unwrap().is_empty());
        assert!(quarantine_conflicting(&mods.join("missing")).unwrap().is_empty());
    }

    #[test]
    fn warm_marker_detects_missing_files_and_is_fast() {
        let _g = crate::paths::test_home_lock();
        let home = tmp("home");
        std::env::set_var("LUMINOS_HOME", &home);
        let files: Vec<PathBuf> = (0..4000)
            .map(|i| {
                let p = home.join(format!("assets/objects/{:02x}/{i}", i % 256));
                fs::create_dir_all(p.parent().unwrap()).unwrap();
                fs::write(&p, b"x").unwrap();
                p
            })
            .collect();
        assert!(!is_warm("1.21.4", "fabric", &files), "no marker yet");
        write_marker("1.21.4", "fabric", "0.20.1", &files);
        assert!(home.join(".luminos-verified-1.21.4.json").exists());
        let t = std::time::Instant::now();
        assert!(is_warm("1.21.4", "fabric", &files));
        let ms = t.elapsed().as_millis();
        assert!(ms < 250, "warm check over 4000 files took {ms} ms");
        println!("warm check over 4000 files: {ms} ms");
        assert!(!is_warm("1.21.4", "quilt", &files));
        fs::remove_file(&files[17]).unwrap();
        assert!(!is_warm("1.21.4", "fabric", &files), "a deleted file must force a re-verify");
        assert_eq!(pinned_loader_version("1.21.4", "fabric").as_deref(), Some("0.20.1"));
        std::env::remove_var("LUMINOS_HOME");
    }

    #[test]
    fn loader_version_is_parsed_from_profile_id() {
        assert_eq!(loader_version_from_id("fabric-loader-0.20.1-1.21.4", "1.21.4").as_deref(), Some("0.20.1"));
        assert_eq!(loader_version_from_id("1.21.4", "1.21.4"), None);
    }
}
