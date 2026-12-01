//! Launch engine phase 7: the remapped Luminos Client JAR and the Modrinth performance stack.
//!
//! Everything network-related here is non-fatal: an offline launch still starts the game, just without the extra mods.
use crate::{
    download::{self, Progress, Task},
    modrinth,
};
use anyhow::{anyhow, Context, Result};
use std::{fs, path::{Path, PathBuf}};

/// Modrinth project slugs of the Fabric performance stack installed next to the client.
/// (`moreculling` is not part of it: it conflicts with the client's Mixins and is quarantined by `health`.)
pub const PERF_STACK: [&str; 7] = ["fabric-api", "sodium", "lithium", "ferrite-core", "immediatelyfast", "entityculling", "modernfix"];

#[derive(Clone, Debug)]
pub struct Resolved {
    pub slug: String,
    pub version_number: String,
    pub filename: String,
    pub url: String,
    pub sha1: String,
    pub size: u64,
}

/// Newest Fabric build of `slug` for exactly `mc` (a release if there is one).
pub fn resolve_one(slug: &str, mc: &str) -> Result<Resolved> {
    let v = modrinth::best_version(modrinth::versions(slug, Some("fabric"), Some(mc))?).ok_or_else(|| anyhow!("{slug} has no Fabric build for Minecraft {mc}"))?;
    let f = v.primary_file().ok_or_else(|| anyhow!("{slug} {} has no file", v.version_number))?;
    Ok(Resolved { slug: slug.into(), version_number: v.version_number.clone(), filename: f.filename.clone(), url: f.url.clone(), sha1: f.hashes.sha1.clone(), size: f.size })
}

/// Resolve the whole stack; one failure never hides the others.
pub fn resolve_stack(mc: &str) -> Vec<(String, Result<Resolved>)> {
    PERF_STACK.iter().map(|s| (s.to_string(), resolve_one(s, mc))).collect()
}

fn is_luminos_jar(name: &str) -> bool {
    let n = name.to_ascii_lowercase();
    n.contains("luminos") && n.ends_with(".jar")
}

/// Delete every old `*luminos*.jar` in `mods_dir`, then copy the freshly remapped client JAR in. Returns the installed path.
pub fn install_client_jar(mods_dir: &Path, remapped_jar: &Path) -> Result<PathBuf> {
    fs::create_dir_all(mods_dir)?;
    for e in fs::read_dir(mods_dir)?.flatten() {
        if is_luminos_jar(&e.file_name().to_string_lossy()) {
            let _ = fs::remove_file(e.path());
        }
    }
    let name = remapped_jar.file_name().ok_or_else(|| anyhow!("client jar has no file name"))?;
    let dest = mods_dir.join(name);
    fs::copy(remapped_jar, &dest).with_context(|| format!("copying {}", remapped_jar.display()))?;
    Ok(dest)
}

/// True if a jar for `slug` is already in `mods_dir` (two builds of one mod crash Fabric, so an existing one is left alone).
pub fn already_installed(mods_dir: &Path, slug: &str) -> bool {
    let want = slug.replace('-', "").to_ascii_lowercase();
    fs::read_dir(mods_dir).map(|rd| rd.flatten().any(|e| {
        let n = e.file_name().to_string_lossy().replace('-', "").to_ascii_lowercase();
        n.ends_with(".jar") && n.starts_with(&want)
    })).unwrap_or(false)
}

#[derive(Default, Debug)]
pub struct StackReport {
    pub installed: Vec<String>,
    pub kept: Vec<String>,
    pub skipped: Vec<String>,
}

/// Download the performance stack for `mc` into `mods_dir` (SHA-1 verified) and write the tuned Sodium / ImmediatelyFast configs.
/// Never returns an error: problems are listed in `skipped`.
pub fn install_perf_stack(game_dir: &Path, mc: &str, p: &Progress) -> StackReport {
    let mods_dir = game_dir.join("mods");
    let mut rep = StackReport::default();
    let _ = fs::create_dir_all(&mods_dir);
    let mut tasks = vec![];
    for (slug, r) in resolve_stack(mc) {
        if already_installed(&mods_dir, &slug) {
            rep.kept.push(slug);
            continue;
        }
        match r {
            Ok(r) => {
                tasks.push(Task { url: r.url, path: mods_dir.join(&r.filename), sha1: Some(r.sha1).filter(|s| !s.is_empty()), size: r.size });
                rep.installed.push(format!("{slug} {}", r.version_number));
            }
            Err(e) => rep.skipped.push(format!("{slug}: {e:#}")),
        }
    }
    if !tasks.is_empty() {
        p.set_stage("Installing performance mods…");
        if let Err(e) = download::download_all(tasks, 4, p) {
            rep.skipped.push(format!("download: {e:#}"));
            rep.installed.clear();
        }
    }
    if let Err(e) = write_tuned_configs(game_dir) {
        rep.skipped.push(format!("configs: {e:#}"));
    }
    rep
}

/// `config/sodium-options.json` and `config/immediatelyfast.json` (only written when the player has none yet).
pub fn write_tuned_configs(game_dir: &Path) -> Result<Vec<&'static str>> {
    crate::perfconfig::write_defaults(game_dir)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn replaces_every_old_luminos_jar() {
        let d = std::env::temp_dir().join(format!("luminos-mods-unit-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        let mods = d.join("mods");
        fs::create_dir_all(&mods).unwrap();
        fs::write(mods.join("luminos-client-4.4.0-mc1.21.4.jar"), "old").unwrap();
        fs::write(mods.join("Luminos-Old.JAR"), "old").unwrap();
        fs::write(mods.join("sodium-fabric-0.6.jar"), "keep").unwrap();
        let new = d.join("luminos-client-5.0.0-mc1.21.4.jar");
        fs::write(&new, "new").unwrap();
        install_client_jar(&mods, &new).unwrap();
        let mut names: Vec<String> = fs::read_dir(&mods).unwrap().flatten().map(|e| e.file_name().to_string_lossy().to_string()).collect();
        names.sort();
        assert_eq!(names, vec!["luminos-client-5.0.0-mc1.21.4.jar", "sodium-fabric-0.6.jar"]);
        assert!(already_installed(&mods, "sodium"));
        assert!(!already_installed(&mods, "lithium"));
        let _ = fs::remove_dir_all(&d);
    }
}
