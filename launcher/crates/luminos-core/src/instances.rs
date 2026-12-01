//! Instances: isolated game folders, each with its own version, loader, mods and settings.
use crate::{paths, store};
use anyhow::{bail, Result};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
};

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum Loader {
    #[default]
    Vanilla,
    Fabric,
    Quilt,
    Forge,
    NeoForge,
}

impl Loader {
    pub const ALL: [Loader; 5] = [
        Loader::Vanilla,
        Loader::Fabric,
        Loader::Quilt,
        Loader::Forge,
        Loader::NeoForge,
    ];
    pub fn label(self) -> &'static str {
        match self {
            Loader::Vanilla => "Vanilla",
            Loader::Fabric => "Fabric",
            Loader::Quilt => "Quilt",
            Loader::Forge => "Forge",
            Loader::NeoForge => "NeoForge",
        }
    }
    /// Modrinth `categories` value for this loader.
    pub fn modrinth_id(self) -> Option<&'static str> {
        match self {
            Loader::Vanilla => None,
            Loader::Fabric => Some("fabric"),
            Loader::Quilt => Some("quilt"),
            Loader::Forge => Some("forge"),
            Loader::NeoForge => Some("neoforge"),
        }
    }
    /// Launching this loader is implemented in the engine today.
    pub fn supported(self) -> bool {
        matches!(self, Loader::Vanilla | Loader::Fabric | Loader::Quilt)
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(default)]
pub struct Instance {
    pub id: String,
    pub name: String,
    pub mc_version: String,
    pub loader: Loader,
    pub loader_version: Option<String>,
    pub created: i64,
    pub last_played: Option<i64>,
    pub playtime_secs: u64,
    pub memory_mb: Option<u32>,
    pub java_path: Option<String>,
    pub jvm_args: String,
    pub notes: String,
    pub favorite: bool,
    /// Palette index used for the generated icon.
    pub color: u8,
    /// Set when created from a preset such as the Luminos Client bundle.
    pub preset: Option<String>,
}

impl Instance {
    pub fn dir(&self) -> PathBuf {
        paths::instances_dir().join(&self.id)
    }
    pub fn game_dir(&self) -> PathBuf {
        self.dir().join("minecraft")
    }
    pub fn save(&self) -> Result<()> {
        store::write_json(&self.dir().join("instance.json"), self)
    }
    pub fn subtitle(&self) -> String {
        match self.loader {
            Loader::Vanilla => format!("Vanilla {}", self.mc_version),
            l => format!("{} · {}", l.label(), self.mc_version),
        }
    }
}

pub fn list() -> Vec<Instance> {
    let mut out = vec![];
    if let Ok(rd) = fs::read_dir(paths::instances_dir()) {
        for e in rd.flatten() {
            let f = e.path().join("instance.json");
            if f.exists() {
                let inst: Instance = store::read_json(&f);
                if !inst.id.is_empty() {
                    out.push(inst);
                }
            }
        }
    }
    out.sort_by(|a, b| {
        b.last_played
            .unwrap_or(0)
            .cmp(&a.last_played.unwrap_or(0))
            .then(b.created.cmp(&a.created))
    });
    out
}

pub fn create(
    name: &str,
    mc_version: &str,
    loader: Loader,
    loader_version: Option<String>,
) -> Result<Instance> {
    let name = name.trim();
    if name.is_empty() {
        bail!("Give your instance a name");
    }
    let base = paths::slugify(name);
    let mut id = base.clone();
    let mut n = 2;
    while paths::instances_dir().join(&id).exists() {
        id = format!("{base}-{n}");
        n += 1;
    }
    let inst = Instance {
        id,
        name: name.to_string(),
        mc_version: mc_version.to_string(),
        loader,
        loader_version,
        created: store::now_unix(),
        color: (store::now_unix() % 8) as u8,
        ..Default::default()
    };
    for sub in [
        "mods",
        "resourcepacks",
        "shaderpacks",
        "saves",
        "screenshots",
        "config",
    ] {
        fs::create_dir_all(inst.game_dir().join(sub))?;
    }
    inst.save()?;
    Ok(inst)
}

/// Minecraft version a missing instance is created with: the newest one the bundled Luminos Client is built for.
pub const DEFAULT_MC: &str = "1.21.11";
/// The id of the stock Luminos Client instance.
pub const CLIENT_ID: &str = "luminos-client";

/// Look an instance up by id and never fail because it is missing. A known id gets its folders re-created if they were
/// deleted; an unknown id is created on the spot (Fabric, newest supported Minecraft; an id that is itself a Minecraft
/// version such as `1.8.9` or `26.1.2` uses that version) and written to disk, so "That instance no longer exists" cannot happen.
pub fn ensure(id: &str) -> Result<Instance> {
    let id = id.trim();
    let id = if id.is_empty() { CLIENT_ID } else { id };
    if let Some(found) = list().into_iter().find(|i| i.id == id) {
        ensure_dirs(&found)?;
        return Ok(found);
    }
    let looks_like_mc = id.chars().next().is_some_and(|c| c.is_ascii_digit()) && id.contains('.') && id.chars().all(|c| c.is_ascii_digit() || c == '.');
    let (name, mc) = if id == CLIENT_ID {
        ("Luminos Client".to_string(), DEFAULT_MC.to_string())
    } else if looks_like_mc {
        (format!("Minecraft {id}"), id.to_string())
    } else {
        (id.to_string(), DEFAULT_MC.to_string())
    };
    let inst = Instance {
        id: paths::slugify(id),
        name,
        loader: if mc.starts_with("1.8") { Loader::Vanilla } else { Loader::Fabric },
        mc_version: mc,
        created: store::now_unix(),
        color: (store::now_unix() % 8) as u8,
        preset: (id == CLIENT_ID).then(|| "luminos-client".to_string()),
        ..Default::default()
    };
    ensure_dirs(&inst)?;
    inst.save()?;
    Ok(inst)
}

/// Create the instance folder and its standard sub-folders (idempotent).
pub fn ensure_dirs(inst: &Instance) -> Result<()> {
    for sub in ["mods", "resourcepacks", "shaderpacks", "saves", "screenshots", "config", "logs"] {
        fs::create_dir_all(inst.game_dir().join(sub))?;
    }
    Ok(())
}

pub fn delete(id: &str) -> Result<()> {
    let dir = paths::instances_dir().join(id);
    if dir.exists() {
        fs::remove_dir_all(dir)?;
    }
    Ok(())
}

fn copy_dir(src: &Path, dst: &Path) -> Result<()> {
    fs::create_dir_all(dst)?;
    for e in fs::read_dir(src)?.flatten() {
        let to = dst.join(e.file_name());
        if e.path().is_dir() {
            copy_dir(&e.path(), &to)?;
        } else {
            fs::copy(e.path(), to)?;
        }
    }
    Ok(())
}

pub fn duplicate(id: &str) -> Result<Instance> {
    let src: Instance = store::read_json(&paths::instances_dir().join(id).join("instance.json"));
    let mut copy = src.clone();
    copy.name = format!("{} (copy)", src.name);
    let base = paths::slugify(&copy.name);
    let mut nid = base.clone();
    let mut n = 2;
    while paths::instances_dir().join(&nid).exists() {
        nid = format!("{base}-{n}");
        n += 1;
    }
    copy.id = nid;
    copy.playtime_secs = 0;
    copy.last_played = None;
    copy.created = store::now_unix();
    copy_dir(&src.dir(), &copy.dir())?;
    copy.save()?;
    Ok(copy)
}

pub struct World {
    pub name: String,
    pub modified: i64,
}

pub fn worlds(inst: &Instance) -> Vec<World> {
    let mut v = vec![];
    if let Ok(rd) = fs::read_dir(inst.game_dir().join("saves")) {
        for e in rd.flatten() {
            if e.path().is_dir() {
                let modified = e
                    .metadata()
                    .and_then(|m| m.modified())
                    .ok()
                    .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                    .map(|d| d.as_secs() as i64)
                    .unwrap_or(0);
                v.push(World {
                    name: e.file_name().to_string_lossy().to_string(),
                    modified,
                });
            }
        }
    }
    v.sort_by_key(|e| std::cmp::Reverse(e.modified));
    v
}

#[cfg(test)]
mod tests {
    use super::*;

    fn home() -> (std::sync::MutexGuard<'static, ()>, PathBuf) {
        let g = paths::test_home_lock();
        let d = std::env::temp_dir().join(format!("luminos-inst-{}-{}", std::process::id(), store::now_unix()));
        let _ = fs::remove_dir_all(&d);
        std::env::set_var("LUMINOS_HOME", &d);
        (g, d)
    }

    #[test]
    fn missing_instance_is_created_not_an_error() {
        let (_g, d) = home();
        let a = ensure("luminos-client").unwrap();
        assert_eq!((a.mc_version.as_str(), a.loader), (DEFAULT_MC, Loader::Fabric));
        assert!(a.game_dir().join("mods").is_dir() && a.dir().join("instance.json").is_file());
        assert!(list().iter().any(|i| i.id == "luminos-client"));
        let b = ensure("1.20.4").unwrap();
        assert_eq!(b.mc_version, "1.20.4");
        assert_eq!(ensure("26.1.2").unwrap().mc_version, "26.1.2");
        assert_eq!(ensure("1.8.9").unwrap().loader, Loader::Vanilla);
        assert_eq!(ensure("").unwrap().id, "luminos-client");
        let _ = fs::remove_dir_all(d);
    }

    #[test]
    fn existing_instance_is_kept_and_its_folders_come_back() {
        let (_g, d) = home();
        let made = create("Pvp", "1.21.5", Loader::Fabric, None).unwrap();
        fs::remove_dir_all(made.game_dir().join("mods")).unwrap();
        let got = ensure(&made.id).unwrap();
        assert_eq!(got.mc_version, "1.21.5");
        assert!(got.game_dir().join("mods").is_dir());
        assert_eq!(list().len(), 1);
        let _ = fs::remove_dir_all(d);
    }
}
