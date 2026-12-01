//! Launcher -> game wardrobe sync.
//!
//! The launcher's Wardrobe (skin + cape) is mirrored into `<instance>/minecraft/config/luminos/wardrobe.json` (plus the skin PNG next
//! to it) whenever the player changes it and again right before launch, so the Luminos Client draws the same skin and the same
//! animated cape on its start screen, in its Wardrobe screen and on the player's back. The client re-reads the file when it changes.
use crate::{instances::Instance, paths, store};
use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use std::{fs, path::{Path, PathBuf}};

/// Segments the cape cloth is cut into for the wind animation (the launcher preview and the client use the same count).
pub const CAPE_SEGMENTS: u32 = 16;
/// Relative to the game dir.
pub const SKIN_TEXTURE: &str = "config/luminos/wardrobe-skin.png";

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Wardrobe {
    pub version: u32,
    /// `default`, a preset id, or the id of an uploaded / looked-up skin.
    pub skin_preset: String,
    /// `classic` (4px arms) or `slim` (3px arms).
    pub skin_model: String,
    /// Game-dir relative path of the skin PNG, empty when the player uses the built-in default.
    pub skin_texture: String,
    /// Cape asset id, e.g. `luminos-original-moon`; empty for no cape.
    pub cape_id: String,
    /// `dithered-moon-animated` for the signature moon cape, `static` otherwise.
    pub cape_style: String,
    pub cape_segments: u32,
    pub cape_wave_speed: f32,
    pub cape_shimmer: bool,
    pub updated: i64,
}

impl Default for Wardrobe {
    fn default() -> Self {
        Wardrobe {
            version: 1,
            skin_preset: "default".into(),
            skin_model: "classic".into(),
            skin_texture: String::new(),
            cape_id: "luminos-original-moon".into(),
            cape_style: "dithered-moon-animated".into(),
            cape_segments: CAPE_SEGMENTS,
            cape_wave_speed: 1.0,
            cape_shimmer: true,
            updated: 0,
        }
    }
}

impl Wardrobe {
    /// Build from what the launcher's locker holds. `locker_cape` is the locker item id (`cloak-<asset id>`) or empty.
    pub fn from_locker(skin_preset: &str, slim: bool, has_skin_png: bool, locker_cape: &str, wave_speed: Option<f32>, shimmer: Option<bool>) -> Wardrobe {
        let cape_id = locker_cape.strip_prefix("cloak-").unwrap_or(locker_cape).to_string();
        let moon = cape_id == "luminos-original-moon";
        Wardrobe {
            skin_preset: if skin_preset.is_empty() { "default".into() } else { skin_preset.into() },
            skin_model: if slim { "slim" } else { "classic" }.into(),
            skin_texture: if has_skin_png { SKIN_TEXTURE.into() } else { String::new() },
            cape_style: if cape_id.is_empty() { "none" } else if moon { "dithered-moon-animated" } else { "static" }.into(),
            cape_id,
            cape_wave_speed: wave_speed.unwrap_or(1.0).clamp(0.1, 4.0),
            cape_shimmer: shimmer.unwrap_or(true),
            updated: store::now_unix(),
            ..Default::default()
        }
    }
}

pub fn global_json() -> PathBuf {
    paths::root().join("wardrobe.json")
}
pub fn global_skin() -> PathBuf {
    paths::root().join("wardrobe-skin.png")
}
pub fn instance_json(game_dir: &Path) -> PathBuf {
    game_dir.join("config").join("luminos").join("wardrobe.json")
}

pub fn load() -> Wardrobe {
    fs::read_to_string(global_json()).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
}

/// Decode `data:image/png;base64,....` (or plain base64) to bytes. No dependency: the alphabet is fixed and small.
pub fn decode_data_url(s: &str) -> Option<Vec<u8>> {
    let b64 = s.split_once(',').map(|(_, b)| b).unwrap_or(s);
    let mut out = Vec::with_capacity(b64.len() * 3 / 4);
    let (mut acc, mut bits) = (0u32, 0u32);
    for c in b64.bytes() {
        let v = match c {
            b'A'..=b'Z' => c - b'A',
            b'a'..=b'z' => c - b'a' + 26,
            b'0'..=b'9' => c - b'0' + 52,
            b'+' | b'-' => 62,
            b'/' | b'_' => 63,
            b'=' | b'\n' | b'\r' | b' ' => continue,
            _ => return None,
        };
        acc = (acc << 6) | v as u32;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((acc >> bits) as u8);
            acc &= (1 << bits) - 1;
        }
    }
    (out.len() > 8 && out[..4] == [0x89, b'P', b'N', b'G']).then_some(out)
}

/// Write `wardrobe.json` (and the skin PNG when given / already stored) into one game dir. Atomic.
pub fn write_to(game_dir: &Path, w: &Wardrobe, skin_png: Option<&[u8]>) -> Result<PathBuf> {
    let json = instance_json(game_dir);
    fs::create_dir_all(json.parent().context("no parent")?)?;
    let mut w = w.clone();
    let skin_dst = game_dir.join(SKIN_TEXTURE);
    match skin_png {
        Some(bytes) => fs::write(&skin_dst, bytes)?,
        None if w.skin_texture.is_empty() => {
            let _ = fs::remove_file(&skin_dst);
        }
        None => {
            if let Ok(b) = fs::read(global_skin()) {
                fs::write(&skin_dst, b)?;
            }
        }
    }
    if !skin_dst.exists() {
        w.skin_texture.clear();
    }
    store::write_json(&json, &w)?;
    Ok(json)
}

/// Save the launcher-side copy and push it into every instance. Returns how many instances were written.
pub fn save_and_sync_all(w: &Wardrobe, skin_png: Option<&[u8]>) -> Result<usize> {
    store::write_json(&global_json(), w)?;
    match skin_png {
        Some(b) => fs::write(global_skin(), b)?,
        None if w.skin_texture.is_empty() => {
            let _ = fs::remove_file(global_skin());
        }
        None => {}
    }
    let mut n = 0;
    for inst in crate::instances::list() {
        if write_to(&inst.game_dir(), w, skin_png).is_ok() {
            n += 1;
        }
    }
    Ok(n)
}

/// Right before launch: copy the launcher's saved wardrobe into this instance.
pub fn sync_instance(inst: &Instance) -> Result<PathBuf> {
    write_to(&inst.game_dir(), &load(), None)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::instances::{self, Loader};

    const PNG: [u8; 12] = [0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4];

    fn home() -> (std::sync::MutexGuard<'static, ()>, PathBuf) {
        let g = paths::test_home_lock();
        let d = std::env::temp_dir().join(format!("luminos-ward-{}-{}", std::process::id(), store::now_unix()));
        let _ = fs::remove_dir_all(&d);
        std::env::set_var("LUMINOS_HOME", &d);
        (g, d)
    }

    #[test]
    fn data_url_round_trip() {
        // base64 of PNG header + 1,2,3,4
        let enc = "iVBORw0KGgoBAgME";
        assert_eq!(decode_data_url(&format!("data:image/png;base64,{enc}")).unwrap(), PNG);
        assert!(decode_data_url("data:image/png;base64,AAAAAAAAAAAAAAAA").is_none(), "not a PNG");
        assert!(decode_data_url("%%%").is_none());
    }

    #[test]
    fn locker_cape_maps_to_game_cape_with_16_segments() {
        let w = Wardrobe::from_locker("mine", true, true, "cloak-luminos-original-moon", Some(9.0), Some(false));
        assert_eq!((w.cape_id.as_str(), w.cape_style.as_str(), w.cape_segments), ("luminos-original-moon", "dithered-moon-animated", 16));
        assert_eq!((w.skin_model.as_str(), w.cape_wave_speed, w.cape_shimmer), ("slim", 4.0, false));
        let none = Wardrobe::from_locker("", false, false, "", None, None);
        assert_eq!((none.cape_id.as_str(), none.cape_style.as_str(), none.skin_preset.as_str()), ("", "none", "default"));
    }

    #[test]
    fn sync_writes_every_instance_and_the_skin() {
        let (_g, d) = home();
        let a = instances::create("A", "1.21.11", Loader::Fabric, None).unwrap();
        let b = instances::create("B", "1.21.11", Loader::Fabric, None).unwrap();
        let w = Wardrobe::from_locker("up-1", false, true, "cloak-eclipse-monarch-3d", None, None);
        assert_eq!(save_and_sync_all(&w, Some(&PNG)).unwrap(), 2);
        for i in [&a, &b] {
            let got: Wardrobe = serde_json::from_str(&fs::read_to_string(instance_json(&i.game_dir())).unwrap()).unwrap();
            assert_eq!((got.cape_id.as_str(), got.cape_style.as_str(), got.skin_texture.as_str()), ("eclipse-monarch-3d", "static", SKIN_TEXTURE));
            assert_eq!(fs::read(i.game_dir().join(SKIN_TEXTURE)).unwrap(), PNG);
        }
        // a new instance picks the saved wardrobe up at launch
        let c = instances::create("C", "1.21.11", Loader::Fabric, None).unwrap();
        sync_instance(&c).unwrap();
        assert_eq!(fs::read(c.game_dir().join(SKIN_TEXTURE)).unwrap(), PNG);
        assert_eq!(load().cape_id, "eclipse-monarch-3d");
        let _ = fs::remove_dir_all(d);
    }
}
