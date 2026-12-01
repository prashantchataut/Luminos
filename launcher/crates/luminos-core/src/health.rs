//! Instance health: broken third-party mods, the "verified" warm-launch marker and the one-click Clean & Repair.
use crate::{download::Task, instances::Instance};
use anyhow::Result;
use std::{fs, io, path::{Path, PathBuf}};

/// File-name fragments of third-party mods that are known to break the Luminos Client launch (Mixin conflicts, missing
/// dependencies, duplicate skin handling). They are only ever installed when the player explicitly asks for them in the Mods tab,
/// and even then Luminos keeps them out of the launch of the stock client instance.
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

pub fn is_conflicting(file_name: &str) -> bool {
    let n = file_name.to_ascii_lowercase();
    (n.ends_with(".jar") || n.ends_with(".jar.part")) && CONFLICTING.iter().any(|c| n.contains(c))
}

/// Move every conflicting jar out of `<game dir>/mods` into `<game dir>/mods-quarantine` (nothing is deleted outright).
pub fn quarantine_conflicting(game_dir: &Path) -> io::Result<Vec<String>> {
    let mods = game_dir.join("mods");
    let rd = match fs::read_dir(&mods) {
        Ok(r) => r,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(vec![]),
        Err(e) => return Err(e),
    };
    let mut moved = vec![];
    for e in rd.flatten() {
        let name = e.file_name().to_string_lossy().to_string();
        if e.path().is_file() && is_conflicting(&name) {
            let q = game_dir.join("mods-quarantine");
            fs::create_dir_all(&q)?;
            let dst = q.join(&name);
            let _ = fs::remove_file(&dst);
            if fs::rename(e.path(), &dst).is_err() {
                fs::copy(e.path(), &dst)?;
                fs::remove_file(e.path())?;
            }
            moved.push(name);
        }
    }
    moved.sort();
    Ok(moved)
}

/// Stale Mixin / Fabric remap caches that can keep a broken class alive after the jars were fixed.
pub fn purge_caches(game_dir: &Path) -> Vec<String> {
    let mut gone = vec![];
    for rel in [".mixin.out", ".fabric/processedMods"] {
        let p = game_dir.join(rel);
        if p.exists() && fs::remove_dir_all(&p).is_ok() {
            gone.push(rel.to_string());
        }
    }
    gone
}

/// Config files written by the conflicting mods (a corrupt one is a common reason the mod keeps crashing).
pub fn purge_configs(game_dir: &Path) -> Vec<String> {
    let mut gone = vec![];
    let cfg = game_dir.join("config");
    if let Ok(rd) = fs::read_dir(&cfg) {
        for e in rd.flatten() {
            let n = e.file_name().to_string_lossy().to_ascii_lowercase();
            let hit = e.path().is_file() && CONFLICTING.iter().any(|c| n.contains(c)) && !n.starts_with("luminos");
            if hit && fs::remove_file(e.path()).is_ok() {
                gone.push(e.file_name().to_string_lossy().to_string());
            }
        }
    }
    gone
}

/// Quarantine conflicting jars of every instance (launcher start-up). Returns `(instance id, jars moved)` for those that changed.
pub fn quarantine_all_instances() -> Vec<(String, Vec<String>)> {
    crate::instances::list()
        .into_iter()
        .filter_map(|i| match quarantine_conflicting(&i.game_dir()) {
            Ok(v) if !v.is_empty() => Some((i.id, v)),
            _ => None,
        })
        .collect()
}

#[derive(Debug, Default, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Repair {
    pub quarantined: Vec<String>,
    pub caches: Vec<String>,
    pub configs: Vec<String>,
    pub marker_removed: bool,
}

/// First half of Clean & Repair (the launcher then re-installs the bundled client jar): conflicting jars, Mixin caches and
/// their configs go, and the verified marker is dropped so the next launch re-checks every file once.
pub fn clean(inst: &Instance) -> Result<Repair> {
    crate::instances::ensure_dirs(inst)?;
    let gd = inst.game_dir();
    Ok(Repair {
        quarantined: quarantine_conflicting(&gd)?,
        caches: purge_caches(&gd),
        configs: purge_configs(&gd),
        marker_removed: fs::remove_file(marker_path(inst)).is_ok(),
    })
}

// ------------------------------------------------------------------------- warm-launch marker

pub fn marker_path(inst: &Instance) -> PathBuf {
    inst.dir().join(format!(".luminos-verified-{}.json", inst.mc_version))
}

/// True when the marker says these exact files were verified before and every one is still there with its size. A handful of
/// `stat` calls instead of re-hashing thousands of assets: that is what makes a warm launch start in well under a second.
pub fn warm_ok(marker: &Path, tasks: &[Task]) -> bool {
    let Some(v) = fs::read_to_string(marker).ok().and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok()) else { return false };
    if v["files"].as_u64() != Some(tasks.len() as u64) {
        return false;
    }
    tasks.iter().all(|t| fs::metadata(&t.path).map(|m| m.is_file() && (t.size == 0 || m.len() == t.size)).unwrap_or(false))
}

pub fn write_marker(marker: &Path, mc: &str, files: usize) -> Result<()> {
    crate::store::write_json(marker, &serde_json::json!({ "minecraft": mc, "files": files, "verifiedAt": crate::store::now_unix() }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::instances::{self, Loader};

    fn home() -> (std::sync::MutexGuard<'static, ()>, PathBuf) {
        let g = crate::paths::test_home_lock();
        let d = std::env::temp_dir().join(format!("luminos-health-{}-{}", std::process::id(), crate::store::now_unix()));
        let _ = fs::remove_dir_all(&d);
        std::env::set_var("LUMINOS_HOME", &d);
        (g, d)
    }

    #[test]
    fn names_that_must_go() {
        for n in ["CustomSkinLoader_Fabric-14.20.jar", "appleskin-fabric-mc1.21.jar", "moreculling-fabric-1.21.jar", "reeses-sodium-options-fabric-1.8.jar", "sodium-extra-fabric-0.6.jar", "yet_another_config_lib_v3-3.6.jar", "YACL-fabric.jar"] {
            assert!(is_conflicting(n), "{n}");
        }
        for n in ["sodium-fabric-0.6.jar", "lithium-fabric.jar", "fabric-api-0.141.jar", "luminos-client-6.1.0-mc1.21.11.jar", "readme.txt", "appleskin.txt"] {
            assert!(!is_conflicting(n), "{n}");
        }
    }

    #[test]
    fn repair_quarantines_conflicts_and_keeps_the_rest() {
        let (_g, d) = home();
        let inst = instances::create("Rep", "1.21.11", Loader::Fabric, None).unwrap();
        let gd = inst.game_dir();
        for n in ["CustomSkinLoader.jar", "appleskin.jar", "moreculling.jar", "sodium.jar", "fabric-api.jar"] {
            fs::write(gd.join("mods").join(n), b"x").unwrap();
        }
        fs::create_dir_all(gd.join(".mixin.out")).unwrap();
        fs::write(gd.join("config").join("appleskin.toml"), b"x").unwrap();
        fs::write(gd.join("config").join("luminos-client.json"), b"{}").unwrap();
        write_marker(&marker_path(&inst), "1.21.11", 3).unwrap();
        let r = clean(&inst).unwrap();
        assert_eq!(r.quarantined, vec!["CustomSkinLoader.jar", "appleskin.jar", "moreculling.jar"]);
        assert!(r.marker_removed && r.caches == vec![".mixin.out"] && r.configs == vec!["appleskin.toml"]);
        assert!(gd.join("mods/sodium.jar").exists() && gd.join("mods/fabric-api.jar").exists());
        assert!(!gd.join("mods/appleskin.jar").exists() && gd.join("mods-quarantine/appleskin.jar").exists());
        assert!(gd.join("config/luminos-client.json").exists());
        assert_eq!(quarantine_all_instances().len(), 0, "second pass finds nothing");
        let _ = fs::remove_dir_all(d);
    }

    #[test]
    fn startup_purge_covers_every_instance() {
        let (_g, d) = home();
        let a = instances::create("A", "1.21.11", Loader::Fabric, None).unwrap();
        fs::write(a.game_dir().join("mods/yacl-fabric.jar"), b"x").unwrap();
        let r = quarantine_all_instances();
        assert_eq!(r, vec![(a.id.clone(), vec!["yacl-fabric.jar".to_string()])]);
        let _ = fs::remove_dir_all(d);
    }

    #[test]
    fn warm_marker_needs_every_file_with_its_size() {
        let d = std::env::temp_dir().join(format!("luminos-warm-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        let f = d.join("a.bin");
        fs::write(&f, b"1234").unwrap();
        let t = vec![Task { url: String::new(), path: f.clone(), sha1: None, size: 4 }];
        let m = d.join("m.json");
        assert!(!warm_ok(&m, &t));
        write_marker(&m, "1.21.11", 1).unwrap();
        assert!(warm_ok(&m, &t));
        fs::write(&f, b"12").unwrap();
        assert!(!warm_ok(&m, &t), "size changed");
        write_marker(&m, "1.21.11", 2).unwrap();
        fs::write(&f, b"1234").unwrap();
        assert!(!warm_ok(&m, &t), "file count changed");
        let _ = fs::remove_dir_all(d);
    }
}
