//! Launch engine phase 4 + 5: the Fabric profile, strict library de-duplication and the classpath order Knot needs.
//!
//! Fabric Loader refuses to start when two copies of ASM or Mixin are on the classpath ("duplicate ASM classes found"). Vanilla
//! and the Fabric profile both list some of them, so libraries are keyed by `(group, artifact, classifier)` and only the higher
//! version of each key survives.
use crate::{http, mojang::{Library, VersionJson}};
use anyhow::Result;
use std::{cmp::Ordering, collections::HashMap, path::{Path, PathBuf}};

pub const META: &str = "https://meta.fabricmc.net/v2/versions/loader";
pub const KNOT_CLIENT: &str = "net.fabricmc.loader.impl.launch.knot.KnotClient";

pub fn profile_url(mc: &str, loader: &str) -> String {
    format!("{META}/{mc}/{loader}/profile/json")
}

/// The Fabric launcher profile (`inheritsFrom` the vanilla version).
pub fn fetch_profile(mc: &str, loader: &str) -> Result<VersionJson> {
    http::get_json(&profile_url(mc, loader))
}

/// `(group, artifact, classifier, version)` of a maven name like `net.fabricmc:fabric-loader:0.16.10` or `g:a:v:classifier@ext`.
pub fn coords(name: &str) -> (String, String, String, String) {
    let base = name.split('@').next().unwrap_or(name);
    let p: Vec<&str> = base.split(':').collect();
    let g = |i: usize| p.get(i).copied().unwrap_or("").to_string();
    (g(0), g(1), g(3), g(2))
}

/// Strict identity of a library: group, artifact and classifier (never the version).
pub fn key(name: &str) -> (String, String, String) {
    let (g, a, c, _) = coords(name);
    (g, a, c)
}

/// Semver-ish ordering: numeric parts compare numerically, `+build` metadata is ignored, and `1.0` equals `1.0.0`.
pub fn compare_versions(a: &str, b: &str) -> Ordering {
    fn parts(v: &str) -> Vec<u64> {
        v.split('+').next().unwrap_or(v).split(|c: char| !c.is_ascii_digit()).filter(|s| !s.is_empty()).map(|s| s.parse().unwrap_or(0)).collect()
    }
    let (mut x, mut y) = (parts(a), parts(b));
    let n = x.len().max(y.len());
    x.resize(n, 0);
    y.resize(n, 0);
    x.cmp(&y)
}

/// Keep only the highest version per `(group, artifact, classifier)`. On a tie the library listed first wins; order is stable.
pub fn dedupe_strict(libs: Vec<Library>) -> Vec<Library> {
    let mut out: Vec<Library> = vec![];
    let mut at: HashMap<(String, String, String), usize> = HashMap::new();
    for l in libs {
        let k = key(&l.name);
        match at.get(&k) {
            Some(&i) => {
                if compare_versions(&coords(&l.name).3, &coords(&out[i].name).3) == Ordering::Greater {
                    out[i] = l;
                }
            }
            None => {
                at.insert(k, out.len());
                out.push(l);
            }
        }
    }
    out
}

/// Merge Vanilla + Fabric: Fabric's libraries first, strictly de-duplicated, with Fabric's main class (Knot) and merged arguments.
pub fn merge_profiles(vanilla: &VersionJson, fabric: &VersionJson) -> VersionJson {
    let mut libs = fabric.libraries.clone();
    libs.extend(vanilla.libraries.clone());
    let arguments = match (vanilla.arguments.clone(), fabric.arguments.clone()) {
        (Some(mut v), Some(f)) => {
            v.game.extend(f.game);
            v.jvm.extend(f.jvm);
            Some(v)
        }
        (v, f) => f.or(v),
    };
    VersionJson {
        id: fabric.id.clone(),
        kind: vanilla.kind.clone(),
        main_class: if fabric.main_class.is_empty() { vanilla.main_class.clone() } else { fabric.main_class.clone() },
        minecraft_arguments: fabric.minecraft_arguments.clone().or(vanilla.minecraft_arguments.clone()),
        arguments,
        libraries: dedupe_strict(libs),
        asset_index: vanilla.asset_index.clone(),
        assets: vanilla.assets.clone(),
        downloads: vanilla.downloads.clone(),
        java_version: vanilla.java_version.clone(),
        inherits_from: None,
    }
}

/// Classpath bucket: 0 fabric-loader, 1 intermediary, 2 ASM + Mixin, 3 everything else.
fn bucket(name: &str) -> u8 {
    let (g, a, _, _) = coords(name);
    match (g.as_str(), a.as_str()) {
        ("net.fabricmc", "fabric-loader") => 0,
        ("net.fabricmc", "intermediary") => 1,
        ("org.ow2.asm", _) => 2,
        (_, "sponge-mixin") => 2,
        _ => 3,
    }
}

/// Order libraries: fabric-loader, intermediary, `org.ow2.asm:*` and sponge-mixin, then the rest in their original order.
pub fn order_libraries(libs: &[Library]) -> Vec<Library> {
    let mut v = libs.to_vec();
    v.sort_by_key(|l| bucket(&l.name)); // stable: the original order survives inside a bucket
    v
}

/// Final classpath: ordered library jars (resolved under `libraries_dir`, natives archives included) and the Minecraft client JAR LAST.
pub fn build_classpath(libs: &[Library], libraries_dir: &Path, client_jar: &Path) -> Vec<PathBuf> {
    let mut out: Vec<PathBuf> = vec![];
    for l in order_libraries(libs) {
        for f in crate::mojang::lib_files(&l) {
            let p = libraries_dir.join(&f.path);
            if !out.contains(&p) {
                out.push(p);
            }
        }
    }
    out.retain(|p| p != client_jar);
    out.push(client_jar.to_path_buf());
    out
}

/// Re-order an already resolved classpath (library jars + client jar) by the rules above, client jar last.
pub fn order_paths(cp: Vec<PathBuf>, client_jar: &Path) -> Vec<PathBuf> {
    fn rank(p: &Path) -> u8 {
        let s = p.to_string_lossy().replace('\\', "/");
        let file = s.rsplit('/').next().unwrap_or("");
        if s.contains("/net/fabricmc/fabric-loader/") { 0 }
        else if s.contains("/net/fabricmc/intermediary/") { 1 }
        else if s.contains("/org/ow2/asm/") || file.starts_with("sponge-mixin") { 2 }
        else { 3 }
    }
    let mut v: Vec<PathBuf> = cp.into_iter().filter(|p| p != client_jar).collect();
    v.sort_by_key(|p| rank(p));
    v.push(client_jar.to_path_buf());
    v
}

/// Join with the platform separator: `;` on Windows, `:` elsewhere.
pub fn join_classpath(cp: &[PathBuf], windows: bool) -> String {
    cp.iter().map(|p| p.to_string_lossy().to_string()).collect::<Vec<_>>().join(if windows { ";" } else { ":" })
}

#[cfg(test)]
mod tests {
    use super::*;
    fn l(n: &str) -> Library { Library { name: n.into(), ..Default::default() } }

    #[test]
    fn higher_version_wins_per_group_artifact_classifier() {
        let out = dedupe_strict(vec![l("org.ow2.asm:asm:9.6"), l("org.ow2.asm:asm:9.7.1"), l("org.lwjgl:lwjgl:3.3.3"), l("org.lwjgl:lwjgl:3.3.3:natives-windows"), l("org.ow2.asm:asm:9.2")]);
        let names: Vec<_> = out.iter().map(|x| x.name.as_str()).collect();
        assert_eq!(names, vec!["org.ow2.asm:asm:9.7.1", "org.lwjgl:lwjgl:3.3.3", "org.lwjgl:lwjgl:3.3.3:natives-windows"]);
    }

    #[test]
    fn mixin_build_metadata_does_not_confuse_versions() {
        assert_eq!(compare_versions("0.15.4+mixin.0.8.7", "0.15.3+mixin.0.8.7"), Ordering::Greater);
        assert_eq!(compare_versions("1.0", "1.0.0"), Ordering::Equal);
    }

    #[test]
    fn classpath_order_is_loader_intermediary_asm_rest_client() {
        let libs = vec![l("com.mojang:brigadier:1.3.10"), l("org.ow2.asm:asm:9.7.1"), l("net.fabricmc:sponge-mixin:0.15.4+mixin.0.8.7"), l("net.fabricmc:intermediary:1.21.4"), l("net.fabricmc:fabric-loader:0.16.10")];
        let names: Vec<_> = order_libraries(&libs).into_iter().map(|x| x.name).collect();
        assert_eq!(names[0], "net.fabricmc:fabric-loader:0.16.10");
        assert_eq!(names[1], "net.fabricmc:intermediary:1.21.4");
        assert!(names[2].contains("asm") || names[2].contains("sponge-mixin"));
        assert_eq!(names[4], "com.mojang:brigadier:1.3.10");
    }

    #[test]
    fn separator_follows_platform() {
        let cp = vec![PathBuf::from("a.jar"), PathBuf::from("b.jar")];
        assert_eq!(join_classpath(&cp, true), "a.jar;b.jar");
        assert_eq!(join_classpath(&cp, false), "a.jar:b.jar");
    }
}
