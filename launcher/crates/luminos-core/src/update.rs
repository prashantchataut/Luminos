//! Launcher self-update: find the newest `vX.Y.Z` GitHub release, download `Luminos-Setup.exe`,
//! verify it against the release's `SHA256SUMS.txt`, then run the installer silently.
//!
//! The repository also publishes `android-v*` and `client-v*` releases, so we never use
//! `/releases/latest` (it could return an APK release); we list releases and pick the highest `vX.Y.Z`
//! that has a Windows installer attached.
use crate::{compat, http, paths};
use anyhow::{anyhow, bail, Context, Result};
use serde_json::Value;
use std::path::PathBuf;

pub const RELEASES_API: &str =
    "https://api.github.com/repos/prashantchataut/Luminos/releases?per_page=40";
/// GitHub's own "latest release" pointer. Tried first; see [`check_latest`] for why it is not trusted blindly.
pub const RELEASE_LATEST_API: &str =
    "https://api.github.com/repos/prashantchataut/Luminos/releases/latest";
pub const SETUP_ASSET: &str = "Luminos-Setup.exe";
pub const SUMS_ASSET: &str = "SHA256SUMS.txt";

#[derive(Clone, Debug, PartialEq)]
pub struct Release {
    pub version: String,
    pub tag: String,
    pub notes: String,
    pub page: String,
    pub setup_url: String,
    pub setup_size: u64,
    pub sums_url: Option<String>,
    pub published_at: String,
}

/// `v1.2.3`, `1.2.3` or `1.2.3-beta` -> (1, 2, 3). Anything else -> None.
pub fn parse_version(s: &str) -> Option<(u64, u64, u64)> {
    let s = s.trim().trim_start_matches('v');
    let core = s.split(['-', '+']).next()?;
    let mut it = core.split('.');
    let v = (
        it.next()?.parse().ok()?,
        it.next()?.parse().ok()?,
        it.next()?.parse().ok()?,
    );
    if it.next().is_some() {
        return None;
    }
    Some(v)
}

pub fn is_newer(latest: &str, current: &str) -> bool {
    match (parse_version(latest), parse_version(current)) {
        (Some(a), Some(b)) => a > b,
        _ => false,
    }
}

/// Pick the newest Windows launcher release from the GitHub `releases` array.
pub fn pick_release(releases: &Value) -> Option<Release> {
    // Release candidates are skipped unless explicitly asked for, so nobody is moved onto an rc by accident.
    pick_release_opts(
        releases,
        std::env::var("LUMINOS_UPDATE_PRERELEASE").is_ok_and(|v| v == "1"),
    )
}

/// Same as [`pick_release`] with the prerelease choice made by the caller.
pub fn pick_release_opts(releases: &Value, include_pre: bool) -> Option<Release> {
    let mut best: Option<((u64, u64, u64), Release)> = None;
    for r in releases.as_array()? {
        if r["draft"].as_bool() == Some(true)
            || (r["prerelease"].as_bool() == Some(true) && !include_pre)
        {
            continue;
        }
        let tag = r["tag_name"].as_str()?;
        // Only plain `vX.Y.Z` tags are launcher releases (not android-v*, client-v*).
        if !tag.starts_with('v') {
            continue;
        }
        let Some(ver) = parse_version(tag) else {
            continue;
        };
        let assets = r["assets"].as_array()?;
        let find = |name: &str| assets.iter().find(|a| a["name"].as_str() == Some(name));
        // `Luminos-Setup.exe` first, then any other `.exe` (e.g. `Luminos_5.2.0_x64-setup.exe`).
        let Some(setup) = find(SETUP_ASSET).or_else(|| {
            assets
                .iter()
                .find(|a| a["name"].as_str().is_some_and(|n| n.to_ascii_lowercase().ends_with(".exe")))
        }) else {
            continue;
        };
        let rel = Release {
            version: tag.trim_start_matches('v').to_string(),
            tag: tag.to_string(),
            notes: r["body"].as_str().unwrap_or("").to_string(),
            page: r["html_url"]
                .as_str()
                .unwrap_or("https://github.com/prashantchataut/Luminos/releases")
                .to_string(),
            setup_url: setup["browser_download_url"].as_str()?.to_string(),
            setup_size: setup["size"].as_u64().unwrap_or(0),
            published_at: r["published_at"].as_str().unwrap_or("").to_string(),
            sums_url: find(SUMS_ASSET)
                .and_then(|a| a["browser_download_url"].as_str().map(String::from)),
        };
        if best.as_ref().is_none_or(|(v, _)| ver > *v) {
            best = Some((ver, rel));
        }
    }
    best.map(|(_, r)| r)
}

/// Ask GitHub; `Some` only when a newer launcher release than `current` exists.
pub fn check(current: &str) -> Result<Option<Release>> {
    let v: Value = http::get_json(RELEASES_API)?;
    Ok(pick_release(&v).filter(|r| is_newer(&r.version, current)))
}

/// Ask `/releases/latest` first. The repo also publishes `android-v*` and `client-v*` releases, so when
/// that pointer is not a launcher release with an installer we fall back to scanning the list.
pub fn check_latest(current: &str) -> Result<Option<Release>> {
    if let Ok(v) = http::get_json::<Value>(RELEASE_LATEST_API) {
        if let Some(r) = pick_release(&Value::Array(vec![v])) {
            return Ok(is_newer(&r.version, current).then_some(r));
        }
    }
    check(current)
}

/// The newest launcher release, whether or not it is newer than `current`. The UI uses this to offer
/// "Reinstall / Test Auto-Updater" even when the app is already up to date.
pub fn latest_release() -> Result<Option<Release>> {
    // Source 1: the GitHub Pages manifest (no API rate limit), cache-busted.
    let t = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    if let Ok(v) = http::get_json::<Value>(&format!("{RELEASE_JSON_URL}?t={t}")) {
        if let Some(r) = parse_release_json(&v) {
            return Ok(Some(r));
        }
    }
    // Source 2: GitHub Releases (`/releases/latest`, then the list).
    if let Ok(v) = http::get_json::<Value>(RELEASE_LATEST_API) {
        if let Some(r) = pick_release(&Value::Array(vec![v])) {
            return Ok(Some(r));
        }
    }
    let v: Value = http::get_json(RELEASES_API)?;
    Ok(pick_release(&v))
}

/// Source 1 of the update check: `https://prashantchataut.github.io/Luminos/release.json`.
pub const RELEASE_JSON_URL: &str = "https://prashantchataut.github.io/Luminos/release.json";
/// Always resolves to the newest installer, whatever the .exe is called in the release.
pub const FALLBACK_SETUP_URL: &str =
    "https://github.com/prashantchataut/Luminos/releases/latest/download/Luminos-Setup.exe";

/// Read the site's `release.json`. Anything unpublished, a prerelease or without a plain `X.Y.Z` version is ignored.
/// A missing or foreign installer URL falls back to [`FALLBACK_SETUP_URL`].
pub fn parse_release_json(v: &Value) -> Option<Release> {
    let version = v["version"].as_str()?.trim_start_matches('v');
    parse_version(version)?;
    if v["published"].as_bool() == Some(false) || v["prerelease"].as_bool() == Some(true) {
        return None;
    }
    let setup_url = v["windows"]["url"]
        .as_str()
        .filter(|u| u.starts_with(DOWNLOAD_PREFIX))
        .unwrap_or(FALLBACK_SETUP_URL)
        .to_string();
    Some(Release {
        version: version.to_string(),
        tag: format!("v{version}"),
        notes: String::new(),
        page: v["releasePage"]
            .as_str()
            .unwrap_or("https://github.com/prashantchataut/Luminos/releases")
            .to_string(),
        setup_url,
        setup_size: 0,
        sums_url: v["checksums"]["url"].as_str().map(String::from),
        published_at: String::new(),
    })
}

/// Extract the hash for `file` from a `sha256sum`-style text (`<hex>  <name>`).
pub fn hash_from_sums(text: &str, file: &str) -> Option<String> {
    text.lines().find_map(|l| {
        let mut it = l.split_whitespace();
        let (h, n) = (it.next()?, it.next()?.trim_start_matches('*'));
        (n == file && h.len() == 64).then(|| h.to_ascii_lowercase())
    })
}

/// Download the installer to the cache and verify its SHA-256. A mismatch deletes the file and fails.
pub fn download_verified(rel: &Release) -> Result<PathBuf> {
    download_verified_with_progress(rel, &mut |_, _| {})
}

/// Same as [`download_verified`], reporting `(bytes_done, bytes_total)` while streaming to disk.
pub fn download_verified_with_progress(
    rel: &Release,
    on_progress: &mut dyn FnMut(u64, u64),
) -> Result<PathBuf> {
    use std::io::{Read, Write};
    let sums_url = rel.sums_url.as_ref().ok_or_else(|| {
        anyhow!("this release has no SHA256SUMS.txt; refusing to install an unverified file")
    })?;
    let sums = String::from_utf8_lossy(&http::get_bytes(sums_url)?).to_string();
    let want =
        hash_from_sums(&sums, SETUP_ASSET).context("SHA256SUMS.txt does not list the installer")?;
    let dir = paths::cache_dir().join("update");
    std::fs::create_dir_all(&dir)?;
    let dest = dir.join(format!("Luminos-Setup-{}.exe", rel.version));
    let tmp = dest.with_extension("part");
    let mut resp = http::send_get(&rel.setup_url, &[])?;
    let total = resp.body().content_length().unwrap_or(rel.setup_size);
    let mut reader = resp.body_mut().with_config().limit(u64::MAX).reader();
    let mut file = std::fs::File::create(&tmp)?;
    let (mut done, mut buf) = (0u64, vec![0u8; 64 * 1024]);
    loop {
        let n = reader.read(&mut buf)?;
        if n == 0 {
            break;
        }
        file.write_all(&buf[..n])?;
        done += n as u64;
        on_progress(done, total.max(done));
    }
    drop(file);
    std::fs::rename(&tmp, &dest)?;
    let got = compat::sha256_file(&dest)?;
    if got != want {
        let _ = std::fs::remove_file(&dest);
        bail!("installer checksum mismatch (expected {want}, got {got}); deleted it");
    }
    Ok(dest)
}

/// Only assets of this repository's releases may be installed.
pub const DOWNLOAD_PREFIX: &str = "https://github.com/prashantchataut/Luminos/releases/";

/// `.../download/v2.3.0/Luminos-Setup.exe` -> (`.../download/v2.3.0/SHA256SUMS.txt`, `Luminos-Setup.exe`).
pub fn sums_url_for(url: &str) -> Option<(String, String)> {
    let (dir, file) = url.rsplit_once('/')?;
    (!file.is_empty()).then(|| (format!("{dir}/{SUMS_ASSET}"), file.to_string()))
}

/// Stream an installer from a release asset URL to `dest` (GitHub redirects to its CDN; every hop is audited by `http::send_get`).
/// `on_progress(done, total)` fires at most every 80 ms plus once at the end. The file must be > 1 MB, start with the `MZ`
/// executable header, and match the release's SHA256SUMS.txt entry. On any failure the partial file is deleted.
pub fn download_installer(
    url: &str,
    dest: &std::path::Path,
    on_progress: &mut dyn FnMut(u64, u64),
) -> Result<u64> {
    use std::io::{Read, Write};
    if !url.starts_with(DOWNLOAD_PREFIX) {
        bail!("that download address is not a Luminos release asset");
    }
    let (sums_url, file_name) = sums_url_for(url).context("bad download address")?;
    // The checksum is enforced whenever the release publishes one for this exact file. Releases whose installer carries another
    // name (or a manifest-only source) are still protected by the size, MZ-header and own-repository checks.
    let want = http::get_bytes(&sums_url)
        .ok()
        .and_then(|b| hash_from_sums(&String::from_utf8_lossy(&b), &file_name));
    let tmp = dest.with_extension("part");
    let result = (|| -> Result<u64> {
        let mut resp = http::send_get(url, &[]).context("starting the download")?;
        let total = resp.body().content_length().unwrap_or(0);
        let mut reader = resp.body_mut().with_config().limit(u64::MAX).reader();
        let mut file = std::fs::File::create(&tmp)?;
        let (mut done, mut buf, mut last) = (0u64, vec![0u8; 64 * 1024], std::time::Instant::now());
        on_progress(0, total);
        loop {
            let n = reader.read(&mut buf)?;
            if n == 0 {
                break;
            }
            file.write_all(&buf[..n])?;
            done += n as u64;
            if last.elapsed() >= std::time::Duration::from_millis(80) {
                last = std::time::Instant::now();
                on_progress(done, total.max(done));
            }
        }
        file.flush()?;
        drop(file);
        on_progress(done, done);
        if done <= 1_000_000 {
            bail!("the download is only {done} bytes; that is not the installer");
        }
        let mut head = [0u8; 2];
        std::fs::File::open(&tmp)?.read_exact(&mut head)?;
        if &head != b"MZ" {
            bail!("the download is not a Windows executable (missing MZ header)");
        }
        if let Some(want) = &want {
            let got = compat::sha256_file(&tmp)?;
            if &got != want {
                bail!("installer checksum mismatch (expected {want}, got {got})");
            }
        }
        let _ = std::fs::remove_file(dest);
        std::fs::rename(&tmp, dest)?;
        Ok(done)
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    result
}

/// The batch file that finishes an update after the launcher has exited: wait for the process to release its files,
/// run the NSIS installer silently and wait for it, start the launcher again, delete itself.
/// (`ping -n 3` is the delay because `timeout` refuses to run without a console, which this script does not have.)
pub fn apply_script(installer: &std::path::Path, exe: &std::path::Path) -> String {
    format!(
        "@echo off\r\nping -n 3 127.0.0.1 >nul\r\nstart /wait \"\" \"{inst}\" /S\r\nif exist \"{exe}\" (start \"\" \"{exe}\") else (start \"\" \"%LOCALAPPDATA%\\Programs\\Luminos\\Luminos.exe\")\r\ndel \"%~f0\"\r\n",
        inst = installer.display(),
        exe = exe.display()
    )
}

/// Windows: write `luminos_apply_update.cmd` into the temp folder and start it hidden and detached. The caller then exits the app.
pub fn spawn_apply_script(installer: &std::path::Path) -> Result<PathBuf> {
    if !cfg!(windows) {
        bail!("silent install is Windows-only; open the release page instead");
    }
    let exe = std::env::current_exe().context("finding the running Luminos.exe")?;
    let script = std::env::temp_dir().join("luminos_apply_update.cmd");
    std::fs::write(&script, apply_script(installer, &exe))?;
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP: no console flash, and the script outlives this process.
        std::process::Command::new("cmd.exe")
            .arg("/C")
            .arg(&script)
            .creation_flags(0x0800_0000 | 0x0000_0200)
            .spawn()
            .with_context(|| format!("starting {}", script.display()))?;
    }
    Ok(script)
}

/// Run the verified NSIS installer silently (`/S /UPDATE`). Windows only; the caller should exit the launcher afterwards.
pub fn run_installer(path: &std::path::Path) -> Result<()> {
    if !cfg!(windows) {
        bail!("silent install is Windows-only; open the release page instead");
    }
    std::process::Command::new(path)
        // NSIS (Tauri bundle): /S = silent; /UPDATE makes the installer start the app again when it finishes.
        .args(["/S", "/UPDATE"])
        .spawn()
        .with_context(|| format!("starting {}", path.display()))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn apply_script_waits_installs_silently_restarts_and_deletes_itself() {
        let s = apply_script(
            std::path::Path::new("C:\\T\\Luminos-Update-Setup.exe"),
            std::path::Path::new("C:\\L\\Luminos.exe"),
        );
        assert!(s.contains("ping -n 3 127.0.0.1"));
        assert!(s.contains("start /wait \"\" \"C:\\T\\Luminos-Update-Setup.exe\" /S"));
        assert!(s.contains("start \"\" \"C:\\L\\Luminos.exe\""));
        assert!(s.contains("del \"%~f0\""));
    }

    #[test]
    fn sums_url_sits_next_to_the_asset() {
        let (u, f) = sums_url_for(
            "https://github.com/prashantchataut/Luminos/releases/download/v2.3.0/Luminos-Setup.exe",
        )
        .unwrap();
        assert_eq!(f, "Luminos-Setup.exe");
        assert!(u.ends_with("/v2.3.0/SHA256SUMS.txt"));
    }

    use serde_json::json;

    fn rel(tag: &str, assets: &[&str], draft: bool, pre: bool) -> Value {
        json!({
            "tag_name": tag, "draft": draft, "prerelease": pre, "body": "notes", "html_url": format!("https://github.com/x/y/releases/tag/{tag}"),
            "assets": assets.iter().map(|n| json!({"name": n, "size": 5, "browser_download_url": format!("https://github.com/x/y/releases/download/{tag}/{n}")})).collect::<Vec<_>>()
        })
    }

    #[test]
    fn versions_parse_and_compare() {
        assert_eq!(parse_version("v0.4.0"), Some((0, 4, 0)));
        assert_eq!(parse_version("1.10.2-beta+3"), Some((1, 10, 2)));
        assert_eq!(parse_version("android-v0.2.0"), None);
        assert_eq!(parse_version("1.2"), None);
        assert!(is_newer("0.10.0", "0.9.9"), "numeric, not lexicographic");
        assert!(!is_newer("0.4.0", "0.4.0"));
        assert!(!is_newer("0.3.9", "0.4.0"));
        assert!(!is_newer("garbage", "0.4.0"));
    }

    #[test]
    fn picks_newest_windows_release_and_ignores_other_families() {
        let all = json!([
            rel("android-v0.9.0", &["a.apk"], false, false),
            rel("client-v0.9.0", &["c.jar"], false, false),
            rel(
                "v0.5.0",
                &["Luminos-Setup.exe", "SHA256SUMS.txt"],
                false,
                false
            ),
            rel("v0.6.0", &["Luminos-Setup.exe"], true, false),
            rel("v0.7.0-rc1", &["Luminos-Setup.exe"], false, true),
            rel(
                "v0.4.0",
                &["Luminos-Setup.exe", "SHA256SUMS.txt"],
                false,
                false
            ),
            rel("v0.8.0", &["notes.txt"], false, false),
        ]);
        let r = pick_release(&all).unwrap();
        assert_eq!(r.version, "0.5.0");
        assert!(r.sums_url.is_some());
        assert!(r.setup_url.ends_with("/v0.5.0/Luminos-Setup.exe"));
        assert_eq!(pick_release(&json!([])), None);
    }

    #[test]
    fn reads_hash_from_sums_file() {
        let h = "06194c6143e640f643c7eeb87afc4d2ef44ef4309e3617a3193e62a5732c45f0";
        let text = format!(
            "{}  Luminos-Portable.exe\r\n{h}  Luminos-Setup.exe\r\n",
            "5".repeat(64)
        );
        assert_eq!(
            hash_from_sums(&text, "Luminos-Setup.exe").as_deref(),
            Some(h)
        );
        assert_eq!(hash_from_sums(&text, "Other.exe"), None);
        assert_eq!(
            hash_from_sums("short  Luminos-Setup.exe", "Luminos-Setup.exe"),
            None
        );
    }
}

#[cfg(test)]
mod prerelease_tests {
    use super::*;
    use serde_json::json;

    fn rel(tag: &str, pre: bool) -> Value {
        json!({"tag_name": tag, "draft": false, "prerelease": pre, "body": "n", "html_url": format!("https://github.com/x/y/releases/tag/{tag}"),
            "assets": [{"name": SETUP_ASSET, "browser_download_url": format!("https://x/{tag}/{SETUP_ASSET}"), "size": 10},
                       {"name": SUMS_ASSET, "browser_download_url": format!("https://x/{tag}/{SUMS_ASSET}"), "size": 1}]})
    }

    #[test]
    fn release_candidates_are_hidden_by_default_and_found_when_asked() {
        let list = json!([
            rel("v1.0.0-rc1", true),
            rel("v0.6.0", false),
            rel("client-v0.3.0", false)
        ]);
        assert_eq!(
            pick_release_opts(&list, false).map(|r| r.tag),
            Some("v0.6.0".to_string())
        );
        assert_eq!(
            pick_release_opts(&list, true).map(|r| r.tag),
            Some("v1.0.0-rc1".to_string())
        );
        assert!(is_newer("v1.0.0-rc1", "0.6.0"));
    }
}

#[cfg(test)]
mod updater_v52_tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn test_auto_updater_version_comparison_and_manifest_parsing() {
        // semver: 5.1.0 < 5.2.0, 5.2.0 == 5.2.0, numeric not lexicographic, never "newer" when equal or garbage
        assert!(is_newer("5.2.0", "5.1.0"));
        assert!(!is_newer("5.1.0", "5.2.0"));
        assert!(!is_newer("5.2.0", "5.2.0"), "same version must read as up to date");
        assert!(is_newer("v5.10.0", "5.9.9"));
        assert!(!is_newer("nonsense", "5.2.0"));

        // release.json
        let m = json!({
            "published": true, "version": "5.2.0", "prerelease": false,
            "releasePage": "https://github.com/prashantchataut/Luminos/releases/tag/v5.2.0",
            "windows": { "name": "Luminos-Setup.exe", "url": "https://github.com/prashantchataut/Luminos/releases/download/v5.2.0/Luminos-Setup.exe" },
            "checksums": { "url": "https://github.com/prashantchataut/Luminos/releases/download/v5.2.0/SHA256SUMS.txt" }
        });
        let r = parse_release_json(&m).expect("manifest parses");
        assert_eq!(r.version, "5.2.0");
        assert!(r.setup_url.ends_with("/v5.2.0/Luminos-Setup.exe"));
        assert!(r.sums_url.is_some());
        assert!(!is_newer(&r.version, "5.2.0"));
        assert!(is_newer(&r.version, "5.1.0"));
        // a foreign installer URL is never trusted; the repository's own latest URL is used instead
        let evil = json!({"version": "9.9.9", "windows": {"url": "https://evil.example/x.exe"}});
        assert_eq!(parse_release_json(&evil).unwrap().setup_url, FALLBACK_SETUP_URL);
        // unpublished / prerelease / bad version manifests are ignored
        assert!(parse_release_json(&json!({"version": "5.3.0", "published": false})).is_none());
        assert!(parse_release_json(&json!({"version": "5.3.0", "prerelease": true})).is_none());
        assert!(parse_release_json(&json!({"version": "latest"})).is_none());

        // GitHub Releases: any `.exe` asset is the Windows installer
        let gh = json!([{
            "tag_name": "v5.2.0", "draft": false, "prerelease": false, "body": "n",
            "html_url": "https://github.com/prashantchataut/Luminos/releases/tag/v5.2.0",
            "assets": [
                {"name": "luminos-client-5.2.0.jar", "size": 3, "browser_download_url": "https://github.com/prashantchataut/Luminos/releases/download/v5.2.0/luminos-client-5.2.0.jar"},
                {"name": "Luminos_5.2.0_x64-setup.exe", "size": 9, "browser_download_url": "https://github.com/prashantchataut/Luminos/releases/download/v5.2.0/Luminos_5.2.0_x64-setup.exe"}
            ]
        }]);
        let g = pick_release_opts(&gh, false).expect("an .exe asset is found");
        assert!(g.setup_url.ends_with("Luminos_5.2.0_x64-setup.exe"));
        // the canonical name wins when both exist
        let both = json!([{
            "tag_name": "v5.2.0", "draft": false, "prerelease": false, "body": "", "html_url": "https://github.com/prashantchataut/Luminos/releases/tag/v5.2.0",
            "assets": [
                {"name": "other-setup.exe", "size": 1, "browser_download_url": "https://github.com/prashantchataut/Luminos/releases/download/v5.2.0/other-setup.exe"},
                {"name": "Luminos-Setup.exe", "size": 2, "browser_download_url": "https://github.com/prashantchataut/Luminos/releases/download/v5.2.0/Luminos-Setup.exe"}
            ]
        }]);
        assert!(pick_release_opts(&both, false).unwrap().setup_url.ends_with("/Luminos-Setup.exe"));
        // the direct redirect URL is accepted as a download address and resolves a checksum sibling
        assert!(FALLBACK_SETUP_URL.starts_with(DOWNLOAD_PREFIX));
        let (sums, file) = sums_url_for(FALLBACK_SETUP_URL).unwrap();
        assert_eq!(file, "Luminos-Setup.exe");
        assert!(sums.ends_with("/latest/download/SHA256SUMS.txt"));
    }

    #[test]
    fn user_agent_names_this_version() {
        assert!(crate::http::USER_AGENT.starts_with("Luminos-Launcher/5.2.0"));
    }
}
