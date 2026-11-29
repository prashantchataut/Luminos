//! Launch engine phase 2: the version manifest, the client JAR, the asset index and every asset object.
//!
//! Everything is verified by SHA-1 (`download::fetch_one` skips a file that already matches and re-downloads one that does not)
//! and the 100k-ish asset objects are fetched by [`ASSET_WORKERS`] parallel workers.
use crate::{
    download::{self, Progress, Task},
    http,
    mojang::{Manifest, VersionJson},
    paths,
};
use anyhow::{anyhow, Context, Result};
use serde::Deserialize;
use std::{collections::HashMap, fs, path::{Path, PathBuf}};

pub const VERSION_MANIFEST_V2: &str = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";
pub const ASSET_HOST: &str = "https://resources.download.minecraft.net";
pub const ASSET_WORKERS: usize = 16;
/// The versions the launcher is verified against.
pub const SUPPORTED_VERSIONS: [&str; 6] = ["1.21.4", "1.21.3", "1.21.1", "1.20.4", "1.20.1", "1.8.9"];

#[derive(Deserialize)]
struct AssetIndex {
    objects: HashMap<String, AssetObject>,
}
#[derive(Deserialize)]
struct AssetObject {
    hash: String,
    size: u64,
}

pub fn fetch_manifest_v2() -> Result<Manifest> {
    http::get_json(VERSION_MANIFEST_V2)
}

/// The vanilla version JSON for `id` straight from the v2 manifest.
pub fn fetch_version_json(id: &str) -> Result<VersionJson> {
    let m = fetch_manifest_v2()?;
    let v = m.versions.iter().find(|v| v.id == id).ok_or_else(|| anyhow!("Minecraft {id} is not in Mojang's version manifest"))?;
    http::get_json(&v.url)
}

pub fn client_jar_path(id: &str) -> PathBuf {
    paths::versions_dir().join(id).join(format!("{id}.jar"))
}

pub fn asset_object_path(root: &Path, hash: &str) -> PathBuf {
    root.join("objects").join(&hash[..2]).join(hash)
}

pub fn asset_object_url(hash: &str) -> String {
    format!("{ASSET_HOST}/{}/{hash}", &hash[..2])
}

/// Tasks for the client JAR and the asset index file (the index is needed before the object list is known).
pub fn core_tasks(v: &VersionJson, assets_root: &Path) -> Result<Vec<Task>> {
    let client = v.downloads.as_ref().and_then(|d| d.client.clone()).ok_or_else(|| anyhow!("version {} has no client download", v.id))?;
    let ai = v.asset_index.clone().ok_or_else(|| anyhow!("version {} has no asset index", v.id))?;
    Ok(vec![
        Task { url: client.url, path: client_jar_path(&v.id), sha1: client.sha1, size: client.size },
        Task { url: ai.url, path: assets_root.join("indexes").join(format!("{}.json", ai.id)), sha1: ai.sha1, size: ai.size },
    ])
}

/// One task per asset object listed in the downloaded index.
pub fn object_tasks(v: &VersionJson, assets_root: &Path) -> Result<Vec<Task>> {
    let ai = v.asset_index.clone().ok_or_else(|| anyhow!("version {} has no asset index", v.id))?;
    let index_path = assets_root.join("indexes").join(format!("{}.json", ai.id));
    let index: AssetIndex = serde_json::from_slice(&fs::read(&index_path).with_context(|| format!("reading {}", index_path.display()))?)?;
    Ok(index
        .objects
        .values()
        .filter(|o| o.hash.len() > 2)
        .map(|o| Task { url: asset_object_url(&o.hash), path: asset_object_path(assets_root, &o.hash), sha1: Some(o.hash.clone()), size: o.size })
        .collect())
}

/// Download + verify the client JAR, the index and all assets for `id`. Returns the version JSON and the client JAR path.
pub fn ensure_version(id: &str, p: &Progress) -> Result<(VersionJson, PathBuf)> {
    p.set_stage(format!("Resolving Minecraft {id}…"));
    let v = fetch_version_json(id)?;
    let root = paths::assets_dir();
    download::download_all(core_tasks(&v, &root)?, 2, p)?;
    let objects = object_tasks(&v, &root)?;
    p.set_stage(format!("Downloading assets ({})…", objects.len()));
    download::download_all(objects, ASSET_WORKERS, p)?;
    Ok((v, client_jar_path(id)))
}
