//! Smart Crash Doctor (5.9.0): turns game output or a crash report into ranked findings, each with one self-healing
//! action the UI can run in a click.
//!
//! Layered on [`crate::crash::analyse`] (mod-level findings) and adds the launch-level signatures that decide whether
//! the right fix is *repair the files*, *switch Java*, *give it memory* or *isolate one mod*. Pure and offline: it only
//! reads text, so it is safe to run on anything a stranger pasted. Actions are returned as data; the app decides how
//! to run them (repair and Java switching live in the launcher, never here).
use crate::crash::{self, Fix};
use serde::Serialize;

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Action {
    /// Re-download libraries, assets and natives whose hash or archive is broken.
    RepairLibraries,
    /// Launch with this Java major instead (the launcher downloads it when it is missing).
    #[serde(rename_all = "camelCase")]
    SwitchJava { major: u32 },
    /// Move this mod out of `mods/` into `mods-disabled/` and try again.
    IsolateMod { id: String },
    /// Raise the instance's RAM.
    #[serde(rename_all = "camelCase")]
    MoreMemory { suggested_mb: u32 },
    /// Nothing safe to automate: copy the report.
    CopyReport,
}

impl Action {
    pub fn label(&self) -> String {
        match self {
            Action::RepairLibraries => "Repair & Re-verify Libraries".into(),
            Action::SwitchJava { major } => format!("Auto-Switch to Java {major}"),
            Action::IsolateMod { id } => format!("Isolate {id} & Retry"),
            Action::MoreMemory { suggested_mb } => {
                format!("Raise RAM to {} GB", *suggested_mb as f32 / 1024.0)
            }
            Action::CopyReport => "Copy Diagnostic Report".into(),
        }
    }
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Diagnosis {
    /// Stable machine id: `java-mismatch`, `out-of-memory`, `corrupt-files`, `missing-natives`, `mod-conflict`, ...
    pub code: String,
    pub title: String,
    pub detail: String,
    /// The log line that triggered it, trimmed, so the player can see why Luminos believes this.
    pub evidence: String,
    pub action: Action,
    /// Button label, so UI copy lives next to the logic that decides it.
    pub action_label: String,
}

#[derive(Serialize, Clone, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub findings: Vec<Diagnosis>,
    /// One line for a toast or the console header.
    pub summary: String,
}

fn find_line<'a>(t: &'a str, needles: &[&str]) -> Option<&'a str> {
    t.lines()
        .find(|l| needles.iter().any(|n| l.contains(n)))
        .map(str::trim)
}

fn clip(s: &str) -> String {
    let s: String = s.chars().take(220).collect();
    s
}

fn make(code: &str, title: &str, detail: String, evidence: &str, action: Action) -> Diagnosis {
    Diagnosis {
        code: code.into(),
        title: title.into(),
        detail,
        evidence: clip(evidence),
        action_label: action.label(),
        action,
    }
}

/// `class file version 65.0` -> Java 21.
fn java_from_class_version(t: &str) -> Option<u32> {
    let i = t.find("class file version ")? + "class file version ".len();
    let major: u32 = t[i..]
        .split(|c: char| !c.is_ascii_digit())
        .next()?
        .parse()
        .ok()?;
    major.checked_sub(44).filter(|m| *m >= 8)
}

/// The id inside the first `(id)` after `Mod 'Name'` on a Fabric "Incompatible mod set" line.
fn mod_id_on_line(line: &str) -> Option<String> {
    let i = line.find("Mod '")?;
    let rest = &line[i..];
    let open = rest.find("' (")? + 3;
    let id: String = rest[open..]
        .chars()
        .take_while(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
        .collect();
    (!id.is_empty()).then_some(id)
}

fn bump_ram(current_mb: Option<u32>) -> u32 {
    let base = current_mb.unwrap_or(4096);
    ((base * 3 / 2).clamp(4096, 16384) / 512) * 512
}

/// Analyse `text` (stdout/stderr tail, `latest.log` or a crash report) for a launch of `mc_version` with `memory_mb` RAM.
pub fn diagnose(text: &str, mc_version: &str, memory_mb: Option<u32>) -> Report {
    let t = text;
    let mut out: Vec<Diagnosis> = vec![];

    // 1. Wrong Java: the loader tells us the class file version it could not read.
    if t.contains("UnsupportedClassVersionError") || t.contains("class file version") {
        let need = java_from_class_version(t).unwrap_or_else(|| crate::java::component_for_mc(mc_version).1);
        let ev = find_line(t, &["UnsupportedClassVersionError", "class file version"]).unwrap_or("");
        out.push(make(
            "java-mismatch",
            "This Minecraft build needs a different Java",
            format!("The game or a mod was compiled for Java {need}, but Luminos started it with another runtime. Luminos can switch to Java {need} (and download it if it is missing)."),
            ev,
            Action::SwitchJava { major: need },
        ));
    }

    // 2. Memory.
    if t.contains("OutOfMemoryError") || t.contains("There is insufficient memory") || t.contains("Could not reserve enough space") {
        let ev = find_line(t, &["OutOfMemoryError", "insufficient memory", "Could not reserve"]).unwrap_or("");
        let want = bump_ram(memory_mb);
        out.push(make(
            "out-of-memory",
            "Minecraft ran out of memory",
            format!("The JVM could not get enough RAM{}. Raising the allocation to {} GB usually fixes it; remove shaders or heavy mods if it keeps happening.",
                memory_mb.map(|m| format!(" (it had {} GB)", m as f32 / 1024.0)).unwrap_or_default(),
                want as f32 / 1024.0),
            ev,
            Action::MoreMemory { suggested_mb: want },
        ));
    }

    // 3. Broken downloads: hash mismatches, truncated jars, unreadable archives.
    let corrupt = [
        "SHA1 mismatch", "sha1 mismatch", "SHA-1 mismatch", "Hash mismatch", "hash mismatch", "checksum mismatch",
        "Invalid or corrupt jarfile", "zip END header not found", "invalid LOC header", "ZipException",
        "Error opening zip file or JAR manifest missing", "Could not find or load main class",
    ];
    if let Some(ev) = find_line(t, &corrupt) {
        out.push(make(
            "corrupt-files",
            "A game file is corrupted",
            "A library, asset or jar failed its integrity check or could not be opened. Re-verifying every file against Mojang's hashes and re-downloading the bad ones fixes this.".into(),
            ev,
            Action::RepairLibraries,
        ));
    }

    // 4. Native libraries (LWJGL, OpenAL, ...).
    let natives = [
        "UnsatisfiedLinkError", "Failed to locate library", "no lwjgl", "Can't find dependent libraries", "lwjgl.dll", "glfw.dll", "OpenAL32.dll",
    ];
    if let Some(ev) = find_line(t, &natives) {
        if !out.iter().any(|d| d.code == "corrupt-files") || ev.contains("dll") || ev.contains("lwjgl") {
            out.push(make(
                "missing-natives",
                "A native library (DLL) is missing or blocked",
                "LWJGL or another native DLL could not be loaded. Repairing re-extracts the natives for this version; if it persists, check that antivirus is not quarantining files in the Luminos folder.".into(),
                ev,
                Action::RepairLibraries,
            ));
        }
    }

    // 5. Mods: Fabric's "Incompatible mod set" and Mixin failures name the offender.
    if t.contains("Incompatible mod set") || t.contains("Incompatible mods found") {
        let who = t
            .lines()
            .filter(|l| l.contains("Mod '"))
            .find_map(mod_id_on_line);
        let ev = find_line(t, &["Incompatible mod set", "Incompatible mods found"]).unwrap_or("");
        out.push(match who {
            Some(id) => make(
                "mod-conflict",
                "Incompatible mod set",
                format!("Fabric refused to start because `{id}` does not fit this Minecraft version or its dependencies. Isolating it moves it to mods-disabled so you can retry; re-enable it any time."),
                ev,
                Action::IsolateMod { id },
            ),
            None => make(
                "mod-conflict",
                "Incompatible mod set",
                "Fabric refused to start because the mods do not fit together, but the report does not name one. Copy the report and check the lines under \"Incompatible mod set\".".into(),
                ev,
                Action::CopyReport,
            ),
        });
    }
    if t.contains("MixinApplyError") || t.contains("Mixin apply") || t.contains("InvalidMixinException") || t.contains("Mixin transformation") {
        let ev = find_line(t, &["MixinApplyError", "Mixin apply", "InvalidMixinException", "Mixin transformation"]).unwrap_or("");
        let culprit = crash::analyse(t).into_iter().find_map(|f| match f.fix {
            Fix::DisableMod(id) | Fix::UpdateMod(id) => Some(id),
            _ => None,
        });
        // `*.mixins.json` is the most reliable owner marker when the generic analyser found nothing
        let culprit = culprit.or_else(|| {
            let i = t.find(".mixins.json")?;
            let head = &t[..i];
            let start = head
                .rfind(|c: char| !(c.is_ascii_alphanumeric() || matches!(c, '-' | '_')))
                .map(|p| p + 1)
                .unwrap_or(0);
            let id = &head[start..];
            (!id.is_empty()).then(|| id.to_string())
        });
        if !out.iter().any(|d| d.code == "mod-conflict") {
            out.push(match culprit {
                Some(id) => make(
                    "mixin-failure",
                    "A mod could not patch Minecraft (Mixin error)",
                    format!("`{id}` failed to apply its Mixin: usually it is built for a different Minecraft version, or it clashes with another mod. Isolate it and retry."),
                    ev,
                    Action::IsolateMod { id },
                ),
                None => make(
                    "mixin-failure",
                    "A mod could not patch Minecraft (Mixin error)",
                    "A Mixin failed to apply but the log does not say which mod owns it. Copy the report to find the mod.".into(),
                    ev,
                    Action::CopyReport,
                ),
            });
        }
    }

    // 6. Fallback: something threw, nothing above recognised it.
    if out.is_empty() && (t.contains("Exception") || t.contains("Error") || t.contains("Crash Report")) {
        let ev = find_line(t, &["Exception", "Error"]).unwrap_or("");
        out.push(make(
            "unknown",
            "Minecraft stopped with an error Luminos does not recognise",
            "No known pattern matched. The report is the fastest way to get help: it has the exact error and your versions.".into(),
            ev,
            Action::CopyReport,
        ));
    }

    let summary = match out.first() {
        Some(d) => format!("{} ({} finding{})", d.title, out.len(), if out.len() == 1 { "" } else { "s" }),
        None => "No known problem found in this output.".into(),
    };
    Report { findings: out, summary }
}

// ----------------------------------------------------------------------------------------------- self-healing

#[derive(Serialize, Clone, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RepairSummary {
    pub scanned: u32,
    /// Paths (relative to the Luminos folder) that were unreadable and removed so the next launch downloads them again.
    pub removed: Vec<String>,
}

fn jar_is_readable(p: &std::path::Path) -> bool {
    std::fs::File::open(p)
        .ok()
        .and_then(|f| zip::ZipArchive::new(f).ok())
        .is_some()
}

fn scan_jars(dir: &std::path::Path, root: &std::path::Path, sum: &mut RepairSummary) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let p = e.path();
        if e.file_type().map(|t| t.is_dir()).unwrap_or(false) {
            scan_jars(&p, root, sum);
        } else if p.extension().is_some_and(|x| x == "jar") {
            sum.scanned += 1;
            if !jar_is_readable(&p) && std::fs::remove_file(&p).is_ok() {
                sum.removed.push(p.strip_prefix(root).unwrap_or(&p).display().to_string());
            }
        }
    }
}

/// Repair & Re-verify Libraries. Removes every unreadable library jar and the version's client jar, and clears the
/// instance's extracted natives. The launch engine already re-checks the SHA1 of every file it keeps and downloads
/// whatever is missing or wrong, so the next launch finishes the repair; nothing is downloaded here.
pub fn repair_files(inst: &crate::instances::Instance) -> anyhow::Result<RepairSummary> {
    let root = crate::paths::root();
    let mut sum = RepairSummary::default();
    scan_jars(&crate::paths::libraries_dir(), &root, &mut sum);
    let vdir = crate::paths::versions_dir().join(&inst.mc_version);
    scan_jars(&vdir, &root, &mut sum);
    let natives = inst.dir().join("natives");
    if natives.is_dir() {
        std::fs::remove_dir_all(&natives)?;
        sum.removed.push(natives.strip_prefix(&root).unwrap_or(&natives).display().to_string());
    }
    Ok(sum)
}

fn fabric_id(jar: &std::path::Path) -> Option<String> {
    use std::io::Read;
    let mut z = zip::ZipArchive::new(std::fs::File::open(jar).ok()?).ok()?;
    let mut s = String::new();
    z.by_name("fabric.mod.json").ok()?.take(1 << 20).read_to_string(&mut s).ok()?;
    serde_json::from_str::<serde_json::Value>(&s).ok()?["id"].as_str().map(String::from)
}

/// Isolate Conflicting Mod: rename `mods/<jar>` to `<jar>.disabled` (the same convention the Mods page uses, so it can
/// be switched back on there) for every jar whose Fabric id is `id`, or whose file name contains it. Returns the files
/// it disabled; an id that matches nothing is an error so the UI can say so instead of retrying a launch that cannot change.
pub fn isolate_mod(game_dir: &std::path::Path, id: &str) -> anyhow::Result<Vec<String>> {
    let id = id.trim();
    if id.is_empty() || !id.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.')) {
        anyhow::bail!("`{id}` is not a mod id");
    }
    let mods = game_dir.join("mods");
    let needle = id.to_ascii_lowercase();
    let mut done = vec![];
    for e in std::fs::read_dir(&mods)?.flatten() {
        let p = e.path();
        let Some(name) = p.file_name().and_then(|n| n.to_str()).map(String::from) else { continue };
        if !name.ends_with(".jar") {
            continue;
        }
        let hit = fabric_id(&p).is_some_and(|f| f.eq_ignore_ascii_case(id)) || name.to_ascii_lowercase().contains(&needle);
        if hit {
            std::fs::rename(&p, mods.join(format!("{name}.disabled")))?;
            done.push(name);
        }
    }
    if done.is_empty() {
        anyhow::bail!("no jar in mods/ belongs to `{id}`");
    }
    Ok(done)
}

#[cfg(test)]
mod heal_tests {
    use super::*;
    use std::io::Write;

    fn tmp(tag: &str) -> std::path::PathBuf {
        let d = std::env::temp_dir().join(format!("luminos-diag-{tag}-{}-{}", std::process::id(), std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|t| t.as_nanos()).unwrap_or(0)));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    fn write_jar(path: &std::path::Path, files: &[(&str, &str)]) {
        let mut z = zip::ZipWriter::new(std::fs::File::create(path).unwrap());
        for (n, c) in files {
            z.start_file(*n, zip::write::SimpleFileOptions::default()).unwrap();
            z.write_all(c.as_bytes()).unwrap();
        }
        z.finish().unwrap();
    }

    #[test]
    fn repair_removes_only_unreadable_jars_and_the_natives_folder() {
        let _g = crate::paths::test_home_lock();
        let home = tmp("repair");
        std::env::set_var("LUMINOS_HOME", &home);
        let libs = crate::paths::libraries_dir().join("org/x");
        std::fs::create_dir_all(&libs).unwrap();
        write_jar(&libs.join("good.jar"), &[("a.txt", "a")]);
        std::fs::write(libs.join("truncated.jar"), b"PK\x03\x04 broken").unwrap();
        let inst = crate::instances::Instance { id: "t".into(), mc_version: "1.21.11".into(), ..Default::default() };
        std::fs::create_dir_all(inst.dir().join("natives")).unwrap();
        std::fs::write(inst.dir().join("natives/lwjgl.dll"), b"x").unwrap();
        let s = repair_files(&inst).unwrap();
        assert_eq!(s.scanned, 2);
        assert_eq!(s.removed.len(), 2, "{:?}", s.removed);
        assert!(libs.join("good.jar").exists() && !libs.join("truncated.jar").exists());
        assert!(!inst.dir().join("natives").exists());
        assert_eq!(repair_files(&inst).unwrap().removed.len(), 0);
        let _ = std::fs::remove_dir_all(home);
    }

    #[test]
    fn isolate_disables_by_fabric_id_or_file_name_and_refuses_unknowns() {
        let d = tmp("isolate");
        let mods = d.join("mods");
        std::fs::create_dir_all(&mods).unwrap();
        write_jar(&mods.join("renamed-by-user.jar"), &[("fabric.mod.json", r#"{"id":"sodium","version":"1"}"#)]);
        write_jar(&mods.join("lithium-0.12.jar"), &[("fabric.mod.json", r#"{"id":"lithium"}"#)]);
        let off = isolate_mod(&d, "sodium").unwrap();
        assert_eq!(off, ["renamed-by-user.jar"]);
        assert!(mods.join("renamed-by-user.jar.disabled").exists() && mods.join("lithium-0.12.jar").exists());
        assert_eq!(isolate_mod(&d, "LITHIUM").unwrap(), ["lithium-0.12.jar"]);
        assert!(isolate_mod(&d, "sodium").is_err(), "already disabled, nothing left to isolate");
        assert!(isolate_mod(&d, "../x").is_err());
        let _ = std::fs::remove_dir_all(d);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn first(text: &str) -> Diagnosis {
        diagnose(text, "1.21.11", Some(2048)).findings.remove(0)
    }

    #[test]
    fn unsupported_class_version_maps_to_the_java_that_runs_it() {
        let d = first("Exception in thread \"main\" java.lang.UnsupportedClassVersionError: net/minecraft/client/main/Main has been compiled by a more recent version of the Java Runtime (class file version 69.0), this version of the Java Runtime only recognizes class file versions up to 65.0");
        assert_eq!(d.code, "java-mismatch");
        assert_eq!(d.action, Action::SwitchJava { major: 25 });
        assert_eq!(d.action_label, "Auto-Switch to Java 25");
        let d = first("UnsupportedClassVersionError: x (class file version 65.0)");
        assert_eq!(d.action, Action::SwitchJava { major: 21 });
    }

    #[test]
    fn java_error_without_a_version_falls_back_to_the_minecraft_requirement() {
        let r = diagnose("java.lang.UnsupportedClassVersionError: Foo", "26.1.2", None);
        assert_eq!(r.findings[0].action, Action::SwitchJava { major: 25 });
    }

    #[test]
    fn out_of_memory_suggests_more_ram_within_bounds() {
        let d = first("java.lang.OutOfMemoryError: Java heap space");
        assert_eq!(d.code, "out-of-memory");
        assert_eq!(d.action, Action::MoreMemory { suggested_mb: 4096 });
        let big = diagnose("java.lang.OutOfMemoryError", "1.21.11", Some(12288)).findings.remove(0);
        assert_eq!(big.action, Action::MoreMemory { suggested_mb: 16384 });
        let mid = diagnose("OutOfMemoryError", "1.21.11", Some(6144)).findings.remove(0);
        assert_eq!(mid.action, Action::MoreMemory { suggested_mb: 9216 });
    }

    #[test]
    fn corrupt_libraries_and_missing_dlls_offer_repair() {
        let d = first("[ERROR] SHA1 mismatch for libraries/org/lwjgl/lwjgl/3.3.3/lwjgl-3.3.3.jar");
        assert_eq!((d.code.as_str(), &d.action), ("corrupt-files", &Action::RepairLibraries));
        let d = first("java.lang.UnsatisfiedLinkError: Failed to locate library: lwjgl.dll");
        assert_eq!((d.code.as_str(), &d.action), ("missing-natives", &Action::RepairLibraries));
        let d = first("Error: Invalid or corrupt jarfile C:\\x\\client.jar");
        assert_eq!(d.action, Action::RepairLibraries);
    }

    #[test]
    fn incompatible_mod_set_isolates_the_named_mod() {
        let log = "net.fabricmc.loader.impl.FormattedException: Incompatible mod set!\n\t- Mod 'Sodium' (sodium) 0.5.8 requires version 1.21 of minecraft, but only the wrong version is present: 1.21.11!\n";
        let d = first(log);
        assert_eq!(d.code, "mod-conflict");
        assert_eq!(d.action, Action::IsolateMod { id: "sodium".into() });
        assert_eq!(d.action_label, "Isolate sodium & Retry");
        let none = first("Incompatible mod set!\nsomething else");
        assert_eq!(none.action, Action::CopyReport);
    }

    #[test]
    fn mixin_apply_error_isolates_the_owning_mod() {
        let log = "org.spongepowered.asm.mixin.transformer.throwables.MixinApplyError: Mixin [examplemod.mixins.json:ClientMixin from mod examplemod] from phase [DEFAULT] in config [examplemod.mixins.json] FAILED during APPLY";
        let d = first(log);
        assert_eq!(d.code, "mixin-failure");
        assert_eq!(d.action, Action::IsolateMod { id: "examplemod".into() });
        let anon = first("MixinApplyError: something failed during APPLY");
        assert_eq!(anon.action, Action::CopyReport);
    }

    #[test]
    fn unknown_errors_get_the_copy_action_and_clean_logs_get_nothing() {
        let d = first("java.lang.NullPointerException: boom");
        assert_eq!((d.code.as_str(), &d.action), ("unknown", &Action::CopyReport));
        let ok = diagnose("[Render thread/INFO]: Reloading ResourceManager", "1.21.11", None);
        assert!(ok.findings.is_empty());
        assert_eq!(ok.summary, "No known problem found in this output.");
    }

    #[test]
    fn report_serialises_with_tagged_camel_case_actions() {
        let r = diagnose("OutOfMemoryError", "1.21.11", Some(2048));
        let v = serde_json::to_value(&r).unwrap();
        assert_eq!(v["findings"][0]["action"]["kind"], "moreMemory");
        assert_eq!(v["findings"][0]["action"]["suggestedMb"], 4096);
        assert_eq!(v["findings"][0]["actionLabel"], "Raise RAM to 4 GB");
    }

    #[test]
    fn several_signatures_in_one_log_are_all_reported_most_specific_first() {
        let log = "OutOfMemoryError\nSHA1 mismatch for x.jar\nUnsatisfiedLinkError: lwjgl.dll";
        let codes: Vec<_> = diagnose(log, "1.21.11", None).findings.into_iter().map(|d| d.code).collect();
        assert_eq!(codes, ["out-of-memory", "corrupt-files", "missing-natives"]);
    }
}
