//! Live Minecraft version catalog for the launcher's version picker.
//!
//! Source of truth is Fabric Meta (`/v2/versions/game`, which says which versions Fabric can start and which are stable),
//! cross-checked with Mojang's `version_manifest_v2.json` when it is reachable. When the PC is offline a built-in catalog is
//! used so the picker never looks stuck in an old year. Only versions Fabric can actually start are offered (Fabric Loader
//! supports 1.14 and newer, so 1.8.9 is not listed: offering it would end in a failed launch). Nothing here is hard-coded as "the latest": the recommended version is
//! simply the newest stable release Fabric Meta reports.
use crate::http;
use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

const FABRIC_GAME: &str = "https://meta.fabricmc.net/v2/versions/game";
const MOJANG_MANIFEST: &str = "https://launchermeta.mojang.com/mc/game/version_manifest_v2.json";
const MOJANG_MANIFEST_PISTON: &str = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";

/// Versions players still ask for (competitive, modded, legacy). Shown in their own group when the loader supports them.
pub const POPULAR: &[&str] = &["1.21.4", "1.21.1", "1.20.6", "1.20.4", "1.20.1", "1.19.4", "1.18.2", "1.16.5"];

/// Built-in catalog used offline. Newest first. Refreshed for every release; the live list replaces it as soon as the network answers.
pub const FALLBACK_RELEASES: &[&str] = &[
    "26.3", "26.2", "26.1.2", "26.1", "1.21.11", "1.21.10", "1.21.8", "1.21.5", "1.21.4", "1.21.1", "1.20.6", "1.20.4", "1.20.1", "1.19.4", "1.18.2", "1.16.5",
];

#[derive(Deserialize, Clone, Debug)]
pub struct FabricGame {
    pub version: String,
    #[serde(default)]
    pub stable: bool,
}

#[derive(Deserialize, Clone, Debug)]
pub struct ManifestEntry {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: String,
}
#[derive(Deserialize, Clone, Debug, Default)]
pub struct Manifest {
    #[serde(default)]
    pub versions: Vec<ManifestEntry>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct McVersion {
    pub id: String,
    pub stable: bool,
    /// Short label for the picker row ("Latest", "Recommended", "Long-term", ...).
    pub tag: String,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Group {
    /// `latest` | `popular` | `snapshots`
    pub id: String,
    pub title: String,
    pub versions: Vec<McVersion>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Catalog {
    /// The default pick: the newest stable release.
    pub recommended: String,
    /// `live` (Fabric Meta + Mojang answered) or `fallback` (built-in, offline).
    pub source: String,
    pub groups: Vec<Group>,
}

/// Year-based (26.x and later) or 1.21.x: the "current" line the first group is about.
fn is_current_line(id: &str) -> bool {
    let mut p = id.split('.');
    let a: u32 = p.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    let b: u32 = p.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    a >= 26 || (a == 1 && b == 21)
}

fn tag_for(id: &str, recommended: &str) -> String {
    if id == recommended {
        return "Recommended".into();
    }
    match id {
        "1.21.4" => "Fabric performance".into(),
        "1.21.1" => "Long-term".into(),
        "1.20.6" => "Stable".into(),
        "1.20.4" => "Competitive SMP".into(),
        "1.20.1" => "Modded".into(),
        "1.19.4" | "1.18.2" => "Legacy Fabric".into(),
        "1.16.5" => "Classic modded".into(),
        _ if is_current_line(id) => "Current".into(),
        _ => String::new(),
    }
}

/// Pure catalog builder (unit-tested). `fabric` is newest-first like the API returns it.
/// `mojang` is optional: when present, a version must also exist in Mojang's manifest to be offered.
pub fn build(fabric: &[FabricGame], mojang: Option<&Manifest>, source: &str) -> Catalog {
    let mojang_ids: Option<HashSet<&str>> = mojang.map(|m| m.versions.iter().map(|v| v.id.as_str()).collect());
    let known = |id: &str| mojang_ids.as_ref().map_or(true, |s| s.contains(id));
    let stable: Vec<&FabricGame> = fabric.iter().filter(|g| g.stable && known(&g.version)).collect();
    let recommended = stable.first().map(|g| g.version.clone()).unwrap_or_else(|| FALLBACK_RELEASES[0].to_string());

    let latest: Vec<McVersion> = stable
        .iter()
        .filter(|g| is_current_line(&g.version))
        .map(|g| McVersion { id: g.version.clone(), stable: true, tag: tag_for(&g.version, &recommended) })
        .collect();
    let in_latest: HashSet<&str> = latest.iter().map(|v| v.id.as_str()).collect();
    let popular: Vec<McVersion> = POPULAR
        .iter()
        .filter(|id| !in_latest.contains(*id) && stable.iter().any(|g| g.version == **id))
        .map(|id| McVersion { id: (*id).to_string(), stable: true, tag: tag_for(id, &recommended) })
        .collect();
    // Newest snapshots / pre-releases / release candidates Fabric can start (the API lists newest first).
    let snaps: Vec<McVersion> = fabric
        .iter()
        .filter(|g| !g.stable && known(&g.version))
        .take(12)
        .map(|g| McVersion { id: g.version.clone(), stable: false, tag: "Experimental".into() })
        .collect();

    let mut groups = vec![
        Group { id: "latest".into(), title: "Latest releases".into(), versions: latest },
        Group { id: "popular".into(), title: "Popular for PvP and mods".into(), versions: popular },
    ];
    if !snaps.is_empty() {
        groups.push(Group { id: "snapshots".into(), title: "Snapshots and pre-releases".into(), versions: snaps });
    }
    Catalog { recommended, source: source.into(), groups }
}

/// The offline catalog (no snapshots; they would be stale).
pub fn fallback() -> Catalog {
    let fabric: Vec<FabricGame> = FALLBACK_RELEASES.iter().map(|v| FabricGame { version: (*v).to_string(), stable: true }).collect();
    build(&fabric, None, "fallback")
}

/// Ask Fabric Meta and Mojang. Fabric Meta is required; Mojang is a best-effort cross-check (two hosts are tried).
pub fn fetch_live() -> Result<Catalog> {
    let fabric: Vec<FabricGame> = http::get_json(FABRIC_GAME).context("reading Fabric Meta game versions")?;
    let mojang: Option<Manifest> = http::get_json(MOJANG_MANIFEST).or_else(|_| http::get_json(MOJANG_MANIFEST_PISTON)).ok();
    anyhow::ensure!(!fabric.is_empty(), "Fabric Meta returned no game versions");
    Ok(build(&fabric, mojang.as_ref(), "live"))
}

/// Live when the network answers, the built-in catalog otherwise. Never fails, never blocks longer than the HTTP timeout.
pub fn load() -> Catalog {
    fetch_live().unwrap_or_else(|_| fallback())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn g(v: &str, s: bool) -> FabricGame {
        FabricGame { version: v.into(), stable: s }
    }
    #[test]
    fn newest_stable_is_recommended_and_snapshots_are_separate() {
        let f = vec![g("26.4-pre-2", false), g("26.3", true), g("26.2", true), g("1.21.11", true), g("1.21.4", true), g("1.20.4", true), g("1.8.9", false)];
        let c = build(&f, None, "live");
        assert_eq!(c.recommended, "26.3");
        assert_eq!(c.groups[0].versions.iter().map(|v| v.id.as_str()).collect::<Vec<_>>(), ["26.3", "26.2", "1.21.11", "1.21.4"]);
        assert_eq!(c.groups[1].versions.iter().map(|v| v.id.as_str()).collect::<Vec<_>>(), ["1.20.4"]);
        assert_eq!(c.groups[2].versions[0].id, "26.4-pre-2");
        assert!(!c.groups[2].versions[0].stable);
    }
    #[test]
    fn mojang_manifest_filters_unknown_versions() {
        let f = vec![g("26.3", true), g("1.21.4", true)];
        let m = Manifest { versions: vec![ManifestEntry { id: "1.21.4".into(), kind: "release".into() }] };
        let c = build(&f, Some(&m), "live");
        assert_eq!(c.recommended, "1.21.4");
    }
    #[test]
    fn fallback_is_not_stuck_in_2024() {
        let c = fallback();
        assert_eq!(c.source, "fallback");
        assert_eq!(c.recommended, "26.3");
        let all: Vec<&str> = c.groups.iter().flat_map(|g| g.versions.iter().map(|v| v.id.as_str())).collect();
        for want in ["26.1.2", "26.1", "1.21.11", "1.21.8", "1.21.5", "1.21.4", "1.21.1", "1.20.4", "1.20.1"] {
            assert!(all.contains(&want), "fallback is missing {want}");
        }
    }
}
