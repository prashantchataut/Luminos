//! Launch engine phase 3: pick the libraries that apply to this OS/arch and unpack the LWJGL `.dll`s.
//!
//! LWJGL ships its native code inside `lwjgl-*-natives-windows.jar` archives. The JVM cannot load a DLL from inside a JAR,
//! so every 64-bit `.dll` is copied flat into `<instance>/natives/` (the directory `-Djava.library.path` points at).
use crate::mojang::{self, Library, Rule};
use anyhow::Result;
use std::{fs, io, path::{Path, PathBuf}};

/// Does `rules` allow a library on `os` (`windows`/`linux`/`osx`) and `arch` (`x64`/`x86`/`arm64`)? No rules means yes.
pub fn rules_allow_for(rules: &Option<Vec<Rule>>, os: &str, arch: &str) -> bool {
    let Some(rules) = rules else { return true };
    let mut allowed = false;
    for r in rules {
        let os_ok = r.os.as_ref().map_or(true, |o| {
            let name_ok = o.name.as_deref().map_or(true, |n| n == os);
            let arch_ok = o.arch.as_deref().map_or(true, |a| a == arch || (arch == "x64" && a == "x86_64"));
            name_ok && arch_ok
        });
        if os_ok {
            allowed = r.action == "allow";
        }
    }
    allowed
}

/// Libraries that apply to `os`/`arch`. A `-natives-windows-x86` / `-arm64` library is dropped on x64 even without an arch rule.
pub fn filter_libraries(libs: &[Library], os: &str, arch: &str) -> Vec<Library> {
    libs.iter()
        .filter(|l| rules_allow_for(&l.rules, os, arch))
        .filter(|l| {
            let n = l.name.as_str();
            let other_arch = ["x86", "arm64", "aarch64"].iter().any(|a| n.ends_with(&format!(":natives-{os}-{a}")) || n.ends_with(&format!(":natives-{os}-{a}@jar")));
            !(arch == "x64" && other_arch)
        })
        .cloned()
        .collect()
}

/// Is this library a native archive for `os`?
pub fn is_native_for(name: &str, os: &str) -> bool {
    name.contains(&format!(":natives-{os}"))
}

/// Native archives to extract for `os`/`arch`, read straight from the version JSON (so a Linux CI box can resolve Windows natives;
/// `mojang::lib_files` only answers for the host OS). Handles both styles: modern `...:natives-windows` libraries and the legacy
/// `natives` + `classifiers` map used by 1.12 and older (1.8.9).
pub fn native_artifacts(libs: &[Library], os: &str, arch: &str) -> Vec<mojang::LibFile> {
    let mut out: Vec<mojang::LibFile> = vec![];
    let mut push = |f: mojang::LibFile| {
        if !out.iter().any(|o| o.path == f.path) {
            out.push(f);
        }
    };
    for l in filter_libraries(libs, os, arch) {
        let Some(d) = &l.downloads else { continue };
        if is_native_for(&l.name, os) {
            if let Some(a) = &d.artifact {
                push(mojang::LibFile { path: a.path.clone().unwrap_or_else(|| mojang::maven_path(&l.name)), url: a.url.clone(), sha1: a.sha1.clone(), size: a.size, native: true });
            }
        }
        if let (Some(n), Some(cls)) = (&l.natives, &d.classifiers) {
            if let Some(key) = n.get(os) {
                let key = key.replace("${arch}", if arch == "x86" { "32" } else { "64" });
                if let Some(a) = cls.get(&key) {
                    push(mojang::LibFile { path: a.path.clone().unwrap_or_else(|| mojang::maven_path(&l.name)), url: a.url.clone(), sha1: a.sha1.clone(), size: a.size, native: true });
                }
            }
        }
    }
    out
}

/// Maven paths (relative to the libraries folder) of [`native_artifacts`].
pub fn native_jar_paths(libs: &[Library], os: &str, arch: &str) -> Vec<String> {
    native_artifacts(libs, os, arch).into_iter().map(|f| f.path).collect()
}

fn is_64bit_dll(entry: &str) -> bool {
    let e = entry.replace('\\', "/").to_ascii_lowercase();
    e.ends_with(".dll") && !e.contains("/x86/") && !e.contains("/arm64/") && !e.starts_with("x86/") && !e.starts_with("arm64/") && !e.contains("/32/")
}

/// Extract every 64-bit `.dll` from one natives JAR into `dest` (flat). Returns the file names written.
pub fn extract_dlls(jar: &Path, dest: &Path) -> Result<Vec<String>> {
    fs::create_dir_all(dest)?;
    let mut z = zip::ZipArchive::new(fs::File::open(jar)?)?;
    let mut written = vec![];
    for i in 0..z.len() {
        let mut entry = z.by_index(i)?;
        let Some(name) = entry.enclosed_name() else { continue };
        if !entry.is_file() || !is_64bit_dll(&name.to_string_lossy()) {
            continue;
        }
        let Some(file) = name.file_name().map(|n| n.to_string_lossy().to_string()) else { continue };
        let mut out = fs::File::create(dest.join(&file))?;
        io::copy(&mut entry, &mut out)?;
        written.push(file);
    }
    Ok(written)
}

/// Extract all natives JARs into a clean `natives_dir`. Returns the sorted, de-duplicated DLL names.
pub fn extract_all(jars: &[PathBuf], natives_dir: &Path) -> Result<Vec<String>> {
    let _ = fs::remove_dir_all(natives_dir);
    fs::create_dir_all(natives_dir)?;
    let mut all = vec![];
    for j in jars {
        all.extend(extract_dlls(j, natives_dir)?);
    }
    all.sort();
    all.dedup();
    Ok(all)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn lib(name: &str, rule_os: Option<(&str, Option<&str>)>) -> Library {
        let rules = rule_os.map(|(n, a)| vec![Rule { action: "allow".into(), os: Some(mojang::OsRule { name: Some(n.into()), arch: a.map(String::from) }), features: None }]);
        Library { name: name.into(), rules, ..Default::default() }
    }

    #[test]
    fn x86_and_arm_natives_are_dropped_on_x64() {
        let libs = vec![
            lib("org.lwjgl:lwjgl:3.3.3:natives-windows", Some(("windows", None))),
            lib("org.lwjgl:lwjgl:3.3.3:natives-windows-x86", Some(("windows", Some("x86")))),
            lib("org.lwjgl:lwjgl:3.3.3:natives-windows-arm64", None),
            lib("org.lwjgl:lwjgl:3.3.3:natives-linux", Some(("linux", None))),
            lib("org.lwjgl:lwjgl:3.3.3", None),
        ];
        let kept: Vec<String> = filter_libraries(&libs, "windows", "x64").into_iter().map(|l| l.name).collect();
        assert_eq!(kept, vec!["org.lwjgl:lwjgl:3.3.3:natives-windows", "org.lwjgl:lwjgl:3.3.3"]);
    }

    #[test]
    fn extracts_only_64_bit_dlls_flat() {
        let dir = std::env::temp_dir().join(format!("luminos-natives-unit-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let jar = dir.join("t-natives-windows.jar");
        {
            let mut zw = zip::ZipWriter::new(fs::File::create(&jar).unwrap());
            let o = zip::write::SimpleFileOptions::default();
            for (n, body) in [("windows/x64/org/lwjgl/lwjgl.dll", "64"), ("windows/x86/org/lwjgl/lwjgl.dll", "32"), ("META-INF/MANIFEST.MF", "m"), ("glfw.dll", "g")] {
                zw.start_file(n, o).unwrap();
                zw.write_all(body.as_bytes()).unwrap();
            }
            zw.finish().unwrap();
        }
        let out = dir.join("natives");
        let names = extract_all(&[jar], &out).unwrap();
        assert_eq!(names, vec!["glfw.dll", "lwjgl.dll"]);
        assert_eq!(fs::read_to_string(out.join("lwjgl.dll")).unwrap(), "64");
        let _ = fs::remove_dir_all(&dir);
    }
}
