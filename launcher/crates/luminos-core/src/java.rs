//! Java discovery and automatic Temurin runtime download.
use crate::{download::Progress, http, paths, sys};
use anyhow::{anyhow, Result};
use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
};

#[derive(Clone, Debug)]
pub struct JavaInstall {
    pub path: PathBuf,
    pub major: u32,
}

fn exe() -> &'static str {
    if cfg!(windows) {
        "java.exe"
    } else {
        "java"
    }
}

/// Run `java -version` and parse the major version.
pub fn probe(path: &Path) -> Option<u32> {
    let out = sys::quiet(Command::new(path).arg("-version"))
        .output()
        .ok()?;
    let text =
        String::from_utf8_lossy(&out.stderr).to_string() + &String::from_utf8_lossy(&out.stdout);
    let q = text.split('"').nth(1)?;
    let mut parts = q.split(['.', '_', '-', '+']);
    let first: u32 = parts.next()?.parse().ok()?;
    if first == 1 {
        parts.next()?.parse().ok()
    } else {
        Some(first)
    }
}

fn push_children(list: &mut Vec<PathBuf>, dir: &str, suffix: &str) {
    if let Ok(rd) = fs::read_dir(dir) {
        for e in rd.flatten() {
            list.push(e.path().join(suffix).join("bin").join(exe()));
        }
    }
}

pub fn detect() -> Vec<JavaInstall> {
    let mut cands: Vec<PathBuf> = vec![];
    if let Ok(h) = std::env::var("JAVA_HOME") {
        cands.push(Path::new(&h).join("bin").join(exe()));
    }
    cands.push(PathBuf::from(exe()));
    push_children(&mut cands, "/usr/lib/jvm", "");
    push_children(
        &mut cands,
        "/Library/Java/JavaVirtualMachines",
        "Contents/Home",
    );
    for base in [
        r"C:\Program Files\Java",
        r"C:\Program Files\Eclipse Adoptium",
        r"C:\Program Files\Microsoft",
        r"C:\Program Files\Zulu",
        r"C:\Program Files\BellSoft",
        r"C:\Program Files\Amazon Corretto",
        r"C:\Program Files\Eclipse Foundation",
        r"C:\Program Files (x86)\Java",
    ] {
        push_children(&mut cands, base, "");
    }
    if let Ok(rd) = fs::read_dir(paths::runtimes_dir()) {
        for e in rd.flatten() {
            if let Some(p) = find_java_bin(&e.path()) {
                cands.push(p);
            }
        }
    }
    // Runtimes the official launcher already downloaded (saves a ~50 MB download).
    if let Some(data) = dirs::data_dir() {
        let rt = data.join(".minecraft").join("runtime");
        if let Ok(rd) = fs::read_dir(&rt) {
            for e in rd.flatten() {
                if let Some(p) = find_java_bin(&e.path()) {
                    cands.push(p);
                }
            }
        }
    }
    let mut out: Vec<JavaInstall> = vec![];
    for c in cands {
        if c.components().count() > 1 && !c.exists() {
            continue;
        }
        if let Some(major) = probe(&c) {
            if !out.iter().any(|j| j.path == c) {
                out.push(JavaInstall { path: c, major });
            }
        }
    }
    out
}

fn find_java_bin(dir: &Path) -> Option<PathBuf> {
    for e in fs::read_dir(dir).ok()?.flatten() {
        let p = e.path();
        if p.is_dir() {
            if p.file_name().map(|n| n == "bin").unwrap_or(false) {
                let j = p.join(exe());
                if j.exists() {
                    return Some(j);
                }
            }
            if let Some(f) = find_java_bin(&p) {
                return Some(f);
            }
        }
    }
    None
}

/// Can a Java of major version `have` run a game that needs `need`?
pub fn compatible(have: u32, need: u32) -> bool {
    if need <= 8 {
        have == 8
    } else {
        have >= need
    }
}

/// Pick the best Java for `major`, downloading a managed Temurin JRE if none fits.
pub fn ensure(major: u32, preferred: Option<&str>, p: &Progress) -> Result<PathBuf> {
    if let Some(path) = preferred.filter(|s| !s.is_empty()) {
        let pb = PathBuf::from(path);
        // A manually chosen Java is only honoured when it can actually run this game version
        // (a Java 8 here used to make 1.21 die instantly with UnsupportedClassVersionError).
        if probe(&pb)
            .map(|have| compatible(have, major))
            .unwrap_or(false)
        {
            return Ok(pb);
        }
    }
    let managed = paths::runtimes_dir().join(format!("java-{major}"));
    if let Some(j) = find_java_bin(&managed) {
        return Ok(j);
    }
    let installs = detect();
    let fits = |j: &&JavaInstall| compatible(j.major, major);
    if let Some(j) = installs.iter().filter(fits).min_by_key(|j| j.major) {
        return Ok(j.path.clone());
    }
    p.set_stage(format!("Downloading Java {major} runtime…"));
    let os = if cfg!(windows) {
        "windows"
    } else if cfg!(target_os = "macos") {
        "mac"
    } else {
        "linux"
    };
    let arch = if cfg!(target_arch = "aarch64") {
        "aarch64"
    } else {
        "x64"
    };
    let url = format!("https://api.adoptium.net/v3/binary/latest/{major}/ga/{os}/{arch}/jre/hotspot/normal/eclipse");
    fs::create_dir_all(&managed)?;
    let archive = paths::cache_dir().join(format!("java-{major}.archive"));
    http::download_to(&url, &archive)?;
    p.set_stage("Unpacking Java runtime…");
    if cfg!(windows) {
        let f = fs::File::open(&archive)?;
        let mut z = zip::ZipArchive::new(f)?;
        z.extract(&managed)?;
    } else {
        let f = fs::File::open(&archive)?;
        let gz = flate2::read::GzDecoder::new(f);
        tar::Archive::new(gz).unpack(&managed)?;
    }
    let _ = fs::remove_file(&archive);
    let java = find_java_bin(&managed)
        .ok_or_else(|| anyhow!("Downloaded runtime has no java executable"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Ok(m) = fs::metadata(&java) {
            let mut perm = m.permissions();
            perm.set_mode(0o755);
            let _ = fs::set_permissions(&java, perm);
        }
    }
    Ok(java)
}

// ───────────────────────── portable Java (Windows launch engine, phase 1) ─────────────────────────
//
// A PC with no Java at all must still start Minecraft. The runtime lives in `<root>/runtimes/<component>/` where
// `<component>` is Mojang's own runtime name, so the layout matches the official launcher: `bin/javaw.exe` on Windows.

/// Mojang's official runtime index (every platform, every component).
pub const MOJANG_RUNTIME_INDEX: &str = "https://launchermeta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json";

/// Azul Zulu package search used when Mojang's CDN is unreachable (`{major}`, `{os}`, `{arch}` are filled in by [`azul_query_url`]).
pub fn azul_query_url(major: u32, os: &str, arch: &str) -> String {
    format!("https://api.azul.com/metadata/v1/zulu/packages/?java_version={major}&os={os}&arch={arch}&archive_type={}&java_package_type=jre&latest=true&availability_types=CA", if os == "windows" { "zip" } else { "tar.gz" })
}

/// Which Mojang runtime component (and Java major) a Minecraft version needs when only its name is known.
/// The authoritative answer is always the `javaVersion` block in Mojang's own `<version>.json` (see [`component_for_major`]);
/// this name-based guess is only the fallback for offline use and for tests.
///   26.1 and newer (year-based releases)             -> Java 25, `java-runtime-epsilon`
///   1.20.5 – 1.21.11                                 -> Java 21, `java-runtime-delta`
///   1.17 – 1.20.4                                    -> Java 17, `java-runtime-gamma`
///   1.16.5 and older                                 -> Java 8,  `jre-legacy`
pub fn component_for_mc(mc: &str) -> (&'static str, u32) {
    let mut it = mc.split(|c: char| !c.is_ascii_digit());
    let first: u32 = it.next().and_then(|s| s.parse().ok()).unwrap_or(1);
    if first >= 26 {
        // Year-based releases (26.1, 26.1.2, 26.3, ...) ship on Java 25. Weekly snapshots such as 24w14a also parse as 24 and
        // were Java 21, so only a real year-based number (26+) selects Java 25.
        return component_for_major(25);
    }
    if first != 1 {
        return component_for_major(21);
    }
    let minor: u32 = it.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    let patch: u32 = it.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    if minor > 20 || (minor == 20 && patch >= 5) {
        component_for_major(21)
    } else if minor >= 17 {
        component_for_major(17)
    } else {
        component_for_major(8)
    }
}

/// Mojang runtime component for a Java major taken from `javaVersion.majorVersion` of a version JSON.
/// Any major above the ones we know maps to the newest runtime, so a future Java never fails on a name check.
pub fn component_for_major(major: u32) -> (&'static str, u32) {
    match major {
        0..=8 => ("jre-legacy", 8),
        9..=17 => ("java-runtime-gamma", 17),
        18..=21 => ("java-runtime-delta", 21),
        _ => ("java-runtime-epsilon", 25),
    }
}

/// Mojang's platform key for this machine (`windows-x64`, `windows-arm64`, `linux`, `mac-os`, ...).
pub fn mojang_platform() -> &'static str {
    if cfg!(windows) {
        if cfg!(target_arch = "aarch64") { "windows-arm64" } else if cfg!(target_pointer_width = "32") { "windows-x86" } else { "windows-x64" }
    } else if cfg!(target_os = "macos") {
        if cfg!(target_arch = "aarch64") { "mac-os-arm64" } else { "mac-os" }
    } else {
        "linux"
    }
}

/// `<root>/runtimes/<component>/bin/javaw.exe` (`java` outside Windows).
pub fn portable_java_exe(component: &str) -> PathBuf {
    paths::runtimes_dir().join(component).join("bin").join(if cfg!(windows) { "javaw.exe" } else { "java" })
}

#[derive(Clone, Debug)]
pub struct RuntimeFile {
    pub path: String,
    pub url: String,
    pub sha1: String,
    pub size: u64,
    pub executable: bool,
}

/// A fully resolved Mojang runtime: every file with its SHA-1.
#[derive(Clone, Debug)]
pub struct RuntimePlan {
    pub component: String,
    pub platform: String,
    pub version_name: String,
    pub manifest_url: String,
    pub dirs: Vec<String>,
    pub files: Vec<RuntimeFile>,
}

impl RuntimePlan {
    pub fn total_bytes(&self) -> u64 { self.files.iter().map(|f| f.size).sum() }
    pub fn has(&self, path: &str) -> bool { self.files.iter().any(|f| f.path == path) }
}

/// Resolve `component` for `platform` through Mojang's official index, then fetch the per-runtime file manifest.
pub fn resolve_mojang_runtime(component: &str, platform: &str) -> Result<RuntimePlan> {
    let all: serde_json::Value = http::get_json(MOJANG_RUNTIME_INDEX)?;
    let entry = all
        .get(platform)
        .and_then(|p| p.get(component))
        .and_then(|c| c.get(0))
        .ok_or_else(|| anyhow!("Mojang has no runtime '{component}' for {platform}"))?;
    let manifest_url = entry["manifest"]["url"].as_str().ok_or_else(|| anyhow!("runtime entry has no manifest url"))?.to_string();
    let version_name = entry["version"]["name"].as_str().unwrap_or("").to_string();
    let manifest: serde_json::Value = http::get_json(&manifest_url)?;
    let files = manifest.get("files").and_then(|f| f.as_object()).ok_or_else(|| anyhow!("runtime manifest has no files"))?;
    let (mut dirs, mut out) = (vec![], vec![]);
    for (path, f) in files {
        match f["type"].as_str() {
            Some("directory") => dirs.push(path.clone()),
            Some("file") => {
                let raw = &f["downloads"]["raw"];
                let (Some(url), Some(sha1)) = (raw["url"].as_str(), raw["sha1"].as_str()) else { continue };
                out.push(RuntimeFile { path: path.clone(), url: url.into(), sha1: sha1.into(), size: raw["size"].as_u64().unwrap_or(0), executable: f["executable"].as_bool().unwrap_or(false) });
            }
            _ => {} // "link" entries are only used on macOS/Linux and are recreated by the JVM layout itself
        }
    }
    Ok(RuntimePlan { component: component.into(), platform: platform.into(), version_name, manifest_url, dirs, files: out })
}

/// The Azul Zulu JRE zip/tarball to use when Mojang's runtime cannot be fetched: `(download_url, file_name, package_uuid)`.
pub fn resolve_azul(major: u32, os: &str, arch: &str) -> Result<(String, String, String)> {
    let list: Vec<serde_json::Value> = http::get_json(&azul_query_url(major, os, arch))?;
    // The index also lists the JavaFX ("-fx-") builds; those are far bigger and not needed.
    let pick = list
        .iter()
        .find(|p| !p["name"].as_str().unwrap_or("").contains("-fx-"))
        .or_else(|| list.first())
        .ok_or_else(|| anyhow!("Azul has no Java {major} JRE for {os}-{arch}"))?;
    let (Some(url), Some(name)) = (pick["download_url"].as_str(), pick["name"].as_str()) else { return Err(anyhow!("Azul package entry is incomplete")) };
    Ok((url.into(), name.into(), pick["package_uuid"].as_str().unwrap_or("").into()))
}

/// Phase 1 of the launch engine. Returns the Java executable for `mc`, downloading and SHA-1 verifying Mojang's runtime
/// (16 parallel workers) when `<root>/runtimes/<component>/bin/javaw.exe` is missing, and falling back to Azul Zulu.
pub fn ensure_portable(mc: &str, p: &Progress) -> Result<PathBuf> {
    let (component, major) = component_for_mc(mc);
    let exe_path = portable_java_exe(component);
    if exe_path.exists() {
        return Ok(exe_path);
    }
    let dest = paths::runtimes_dir().join(component);
    p.set_stage(format!("Downloading Java {major} ({component})…"));
    match download_mojang_runtime(component, &dest, p) {
        Ok(()) if exe_path.exists() => return Ok(exe_path),
        Ok(()) => eprintln!("Mojang runtime {component} unpacked without {}", exe_path.display()),
        Err(e) => eprintln!("Mojang runtime download failed ({e:#}); trying Azul Zulu"),
    }
    p.set_stage(format!("Downloading Java {major} (Azul Zulu fallback)…"));
    download_azul_runtime(major, &dest, p)?;
    if exe_path.exists() { Ok(exe_path) } else { find_java_bin(&dest).ok_or_else(|| anyhow!("Azul runtime has no java executable")) }
}

fn download_mojang_runtime(component: &str, dest: &Path, p: &Progress) -> Result<()> {
    let plan = resolve_mojang_runtime(component, mojang_platform())?;
    for d in &plan.dirs {
        fs::create_dir_all(dest.join(d))?;
    }
    let tasks: Vec<crate::download::Task> = plan
        .files
        .iter()
        .map(|f| crate::download::Task { url: f.url.clone(), path: dest.join(&f.path), sha1: Some(f.sha1.clone()), size: f.size })
        .collect();
    crate::download::download_all(tasks, 16, p)?;
    #[cfg(unix)]
    for f in plan.files.iter().filter(|f| f.executable) {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(dest.join(&f.path), fs::Permissions::from_mode(0o755));
    }
    Ok(())
}

fn download_azul_runtime(major: u32, dest: &Path, _p: &Progress) -> Result<()> {
    let (os, arch) = (if cfg!(windows) { "windows" } else if cfg!(target_os = "macos") { "macos" } else { "linux" }, if cfg!(target_arch = "aarch64") { "aarch64" } else { "x64" });
    let (url, name, uuid) = resolve_azul(major, os, arch)?;
    let archive = paths::cache_dir().join(&name);
    http::download_to(&url, &archive)?;
    if !uuid.is_empty() {
        // Azul publishes a SHA-256 per package; verify it when we can get it (never fatal if the details call is down).
        if let Ok(d) = http::get_json::<serde_json::Value>(&format!("https://api.azul.com/metadata/v1/zulu/packages/{uuid}")) {
            if let Some(want) = d["sha256_hash"].as_str() {
                use sha2::{Digest, Sha256};
                let got = format!("{:x}", Sha256::digest(fs::read(&archive)?));
                if !got.eq_ignore_ascii_case(want) {
                    let _ = fs::remove_file(&archive);
                    return Err(anyhow!("Azul archive SHA-256 mismatch"));
                }
            }
        }
    }
    let tmp = dest.with_extension("unpack");
    let _ = fs::remove_dir_all(&tmp);
    fs::create_dir_all(&tmp)?;
    if name.ends_with(".zip") {
        zip::ZipArchive::new(fs::File::open(&archive)?)?.extract(&tmp)?;
    } else {
        tar::Archive::new(flate2::read::GzDecoder::new(fs::File::open(&archive)?)).unpack(&tmp)?;
    }
    // Azul archives hold one top-level folder (`zulu21...-win_x64/`): flatten it so `bin/` sits directly in `dest`.
    let top = fs::read_dir(&tmp)?.flatten().map(|e| e.path()).find(|p| p.is_dir()).unwrap_or_else(|| tmp.clone());
    let _ = fs::remove_dir_all(dest);
    fs::rename(&top, dest)?;
    let _ = fs::remove_dir_all(&tmp);
    let _ = fs::remove_file(&archive);
    Ok(())
}

#[cfg(test)]
mod portable_tests {
    use super::component_for_mc;
    #[test]
    fn maps_minecraft_versions_to_runtimes() {
        assert_eq!(component_for_mc("1.21.4"), ("java-runtime-delta", 21));
        assert_eq!(component_for_mc("1.20.5"), ("java-runtime-delta", 21));
        assert_eq!(component_for_mc("1.20.4"), ("java-runtime-gamma", 17));
        assert_eq!(component_for_mc("1.20.1"), ("java-runtime-gamma", 17));
        assert_eq!(component_for_mc("1.17"), ("java-runtime-gamma", 17));
        assert_eq!(component_for_mc("1.16.5"), ("jre-legacy", 8));
        assert_eq!(component_for_mc("1.8.9"), ("jre-legacy", 8));
        assert_eq!(component_for_mc("26.1"), ("java-runtime-epsilon", 25));
        assert_eq!(component_for_mc("26.3"), ("java-runtime-epsilon", 25));
        assert_eq!(component_for_mc("26.4-snapshot-10"), ("java-runtime-epsilon", 25));
        assert_eq!(component_for_mc("1.21.11"), ("java-runtime-delta", 21));
        assert_eq!(component_for_mc("24w14a"), ("java-runtime-delta", 21));
    }
    #[test]
    fn maps_java_major_from_version_json() {
        use super::component_for_major;
        assert_eq!(component_for_major(8), ("jre-legacy", 8));
        assert_eq!(component_for_major(17), ("java-runtime-gamma", 17));
        assert_eq!(component_for_major(21), ("java-runtime-delta", 21));
        assert_eq!(component_for_major(25), ("java-runtime-epsilon", 25));
        assert_eq!(component_for_major(29), ("java-runtime-epsilon", 25));
    }
}
