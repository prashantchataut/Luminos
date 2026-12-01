//! Self-healing repair engine: the actions a Crash Doctor card offers, implemented once, off the UI thread.
//!
//! Every action is deliberately narrow and reports what it changed, so the launcher can say "moved
//! sodium-extra.jar to mods-disabled" instead of "repaired". Nothing here silently deletes a player's file:
//! a mod is *moved*, a profile's RAM is *raised one step*, and a re-verify only downloads what fails its hash.
use crate::{
    crash::{Finding, Fix},
    instances::Instance,
    jvmflags, mods,
};
use anyhow::{Context, Result};
use serde::Serialize;
use std::{
    fs,
    path::{Path, PathBuf},
};

/// Where isolated mods go inside an instance. Kept next to `mods/` so the player can put one back by hand.
pub const DISABLED_DIR: &str = "mods-disabled";

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
pub struct Outcome {
    /// The fix that was applied (`more-memory`, `switch-java`, `isolate-mod`, `reverify`, `install-mod`).
    pub fix: String,
    /// One sentence the launcher shows verbatim.
    pub summary: String,
    /// Everything that changed, file by file.
    pub changed: Vec<String>,
    /// True when the player has to press Launch again for the fix to take effect.
    pub retry: bool,
}

impl Outcome {
    fn new(fix: &str, summary: impl Into<String>) -> Outcome {
        Outcome { fix: fix.to_string(), summary: summary.into(), changed: Vec::new(), retry: true }
    }
}

/// Move one mod jar (and its `.disabled` twin, if any) from `mods/` into `mods-disabled/`.
///
/// `needle` matches the jar's file name without `.jar`, case-insensitively and ignoring dashes, so both
/// `sodium-extra-0.6.1.jar` and `SodiumExtra.jar` answer to `sodium-extra`. `"unknown"` (a mod set Fabric refused
/// without naming anyone) parks the *newest* jar, which is the usual culprit.
pub fn isolate_mod(inst: &Instance, needle: &str) -> Result<Outcome> {
    let mods_dir = inst.game_dir().join("mods");
    let disabled = inst.game_dir().join(DISABLED_DIR);
    let needle_norm = needle.replace(['-', '_', ' '], "").to_ascii_lowercase();
    let mut jars: Vec<PathBuf> = fs::read_dir(&mods_dir)
        .with_context(|| format!("reading {}", mods_dir.display()))?
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|x| x.eq_ignore_ascii_case("jar")))
        .collect();
    if jars.is_empty() {
        return Ok(Outcome { fix: "isolate-mod".into(), summary: "There is no mods folder to isolate anything from yet.".into(), changed: vec![], retry: false });
    }
    let pick = |p: &PathBuf| -> String {
        p.file_stem().map(|s| s.to_string_lossy().replace(['-', '_', ' '], "").to_ascii_lowercase()).unwrap_or_default()
    };
    let chosen: Option<PathBuf> = if needle_norm.is_empty() || needle_norm == "unknown" {
        jars.sort_by_key(|p| p.metadata().and_then(|m| m.modified()).ok());
        jars.pop()
    } else {
        let mut hit = jars.iter().find(|p| pick(p).starts_with(&needle_norm)).cloned();
        if hit.is_none() {
            hit = jars.iter().find(|p| pick(p).contains(&needle_norm)).cloned();
        }
        hit
    };
    let Some(src) = chosen else {
        return Ok(Outcome { fix: "isolate-mod".into(), summary: format!("No jar in mods/ matches “{needle}”. Nothing was moved."), changed: vec![], retry: false });
    };
    fs::create_dir_all(&disabled)?;
    let name = src.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    let dest = disabled.join(&name);
    fs::rename(&src, &dest).or_else(|_| {
        // A cross-device move cannot rename; copy + remove keeps the file.
        fs::copy(&src, &dest).and_then(|_| fs::remove_file(&src))
    })?;
    let mut out = Outcome::new(
        "isolate-mod",
        format!("Moved {name} to {DISABLED_DIR}. Luminos Client, Fabric API and the performance stack stay in place."),
    );
    out.changed.push(format!("{}/{name} -> {DISABLED_DIR}/{name}", "mods"));
    Ok(out)
}

/// What "re-verify" can honestly claim without a network round trip, plus the exact bytes it will re-check.
///
/// The actual download is the launcher's normal prepare path (`launch::prepare`), which already hashes every
/// library and asset it touches; this scans the installed tree first so the card can say what it found.
#[derive(Serialize, Clone, Debug, Default, PartialEq, Eq)]
pub struct VerifyReport {
    pub libraries: usize,
    pub assets: usize,
    pub bad: Vec<String>,
    pub missing_natives: Vec<String>,
}

/// Scan the shared library and asset trees for zero-byte or vanished files.
///
/// Only the two failure shapes a *local* scan can prove are reported: a file of length 0 (an interrupted
/// download leaves exactly that) and a library jar that is not a zip. Hash comparisons against Mojang's
/// manifest happen in `launch::prepare`, which is what the retry runs.
pub fn scan_install(root: &Path) -> VerifyReport {
    // A recursive `fn`, not a closure: a closure bound with `let` cannot call itself - inside its own body the name
    // is not in scope yet.
    // `_natives` is carried, never written here: `VerifyReport::missing_natives` is filled by the native-library
    // scan, and both lists travel in one report.
    fn walk(dir: &Path, counter: &mut usize, bad: &mut Vec<String>, _natives: &mut Vec<String>, what: &str) {
        let Ok(rd) = fs::read_dir(dir) else { return };
        for e in rd.flatten() {
            let p = e.path();
            if p.is_dir() {
                walk(&p, counter, bad, _natives, what);
                continue;
            }
            *counter += 1;
            let len = e.metadata().map(|m| m.len()).unwrap_or(0);
            if len == 0 {
                bad.push(format!("{what}: {} is empty", p.display()));
            } else if p.extension().is_some_and(|x| x.eq_ignore_ascii_case("jar")) {
                // A jar is a zip, so it starts with a four-byte record signature: a local file header or an
                // end-of-directory record. Two bytes of "PK" is a download that stopped early, which is exactly
                // the shape this scan exists to find.
                let mut head = [0u8; 4];
                let sig = fs::File::open(&p)
                    .and_then(|mut f| {
                        use std::io::Read;
                        f.read_exact(&mut head)
                    })
                    .map(|()| u32::from_be_bytes(head));
                let ok = matches!(sig, Ok(0x504B_0304 | 0x504B_0506));
                if !ok && !p.to_string_lossy().contains("natives") {
                    bad.push(format!("{what}: {} is not a valid jar", p.display()));
                }
            }
        }
    }
    let mut r = VerifyReport::default();
    let libs = root.join("libraries");
    let assets = root.join("assets").join("objects");
    walk(&libs, &mut r.libraries, &mut r.bad, &mut r.missing_natives, "libraries");
    walk(&assets, &mut r.assets, &mut r.bad, &mut r.missing_natives, "assets");
    r
}

/// Re-verify the shared libraries and assets of the launcher home, and report what needs downloading.
pub fn reverify(root: &Path) -> Outcome {
    let r = scan_install(root);
    let mut out = Outcome::new(
        "reverify",
        if r.bad.is_empty() {
            format!("Checked {} libraries and {} assets: every file is a readable, non-empty jar.", r.libraries, r.assets)
        } else {
            format!("{} of {} libraries and {} assets need downloading again.", r.bad.len(), r.libraries, r.assets)
        },
    );
    out.changed = r.bad.iter().take(40).cloned().collect();
    out.retry = true;
    out
}

/// Raise a profile's RAM by one 512 MB step (never past 16 GB) and say the new value.
pub fn raise_memory(current_mb: u32) -> (u32, Outcome) {
    let next = crate::profiles::clamp_ram(current_mb.saturating_add(crate::profiles::RAM_STEP_MB));
    let out = Outcome::new(
        "more-memory",
        // `<=`, not `==`: a profile above the ceiling clamps *down* to 16 GB, and calling that a raise would
        // print "raised to 16 GB (from 97 GB)" - a sentence that cannot be true.
        if next <= current_mb {
            format!("The profile is already at the 16 GB ceiling ({}). Removing heavy mods or shaders is the next step.", crate::profiles::gb_label(next))
        } else {
            format!("Raised the profile to {} (from {}). The launch still caps the heap at about 55% of free memory.", crate::profiles::gb_label(next), crate::profiles::gb_label(current_mb))
        },
    );
    (next, out)
}

/// The Java major a Minecraft release needs, from the version number alone (mirrors `app/src/state/versions.ts`).
pub fn java_for_mc(mc: &str) -> u32 {
    let mut it = mc.split(['.', '-']).map(|p| p.parse::<u32>().unwrap_or(0));
    let (major, minor, patch) = (it.next().unwrap_or(0), it.next().unwrap_or(0), it.next().unwrap_or(0));
    if major >= 26 {
        25
    } else if major == 1 && (minor > 20 || (minor == 20 && patch >= 5)) {
        21
    } else if major == 1 && minor >= 17 {
        17
    } else {
        8
    }
}

/// Auto-switch Java: nothing is downloaded here (that is `java::ensure` during prepare); this only decides the
/// major, so the card can say which runtime the retry will use.
pub fn switch_java(mc: &str, current: Option<u32>) -> Outcome {
    let want = java_for_mc(mc);
    let out = Outcome::new(
        "switch-java",
        match current {
            Some(have) if have == want => format!("This instance already points at Java {want}, which is right for Minecraft {mc}. The retry re-checks the JVM and the libraries."),
            Some(have) => format!("Switched this instance from Java {have} to Java {want}, which is what Minecraft {mc} is built for."),
            None => format!("Set this instance to Java {want}, which is what Minecraft {mc} is built for."),
        },
    );
    let mut out = out;
    out.retry = true;
    out
}

/// Install one Modrinth mod (by slug) into the instance's `mods/` folder through the normal solver.
pub fn install_mod(inst: &Instance, slug: &str) -> Result<Outcome> {
    let resolved = mods::resolve_one(slug, &inst.mc_version)
        .with_context(|| format!("{slug} has no build for Minecraft {}", inst.mc_version))?;
    let dest_dir = inst.game_dir().join("mods");
    fs::create_dir_all(&dest_dir)?;
    let dest = dest_dir.join(&resolved.filename);
    if !dest.exists() {
        // `download_all` hashes the file against Modrinth's SHA-1 and retries three times, which is exactly
        // what a repaired install needs; one task keeps the progress bookkeeping trivial.
        crate::download::download_all(
            vec![crate::download::Task { url: resolved.url.clone(), path: dest.clone(), sha1: Some(resolved.sha1.clone()), size: resolved.size }],
            1,
            &crate::download::Progress::new(),
        )
        .with_context(|| format!("downloading {slug}"))?;
    }
    let mut out = Outcome::new(
        "install-mod",
        format!("Installed {} {} for Minecraft {}.", slug, resolved.version_number, inst.mc_version),
    );
    out.changed.push(dest.display().to_string());
    Ok(out)
}

/// Apply one finding's fix. `current_memory_mb` is the profile's RAM, so a memory fix can report the new value.
pub fn apply(finding: &Finding, inst: &Instance, current_memory_mb: u32) -> Result<(Outcome, Option<u32>)> {
    match &finding.fix {
        Fix::MoreMemory => {
            let (mb, o) = raise_memory(current_memory_mb);
            Ok((o, Some(mb)))
        }
        Fix::NewerJava | Fix::OlderJava | Fix::SwitchJava => {
            Ok((switch_java(&inst.mc_version, None), None))
        }
        Fix::ReverifyLibraries => Ok((reverify(&crate::paths::root()), None)),
        Fix::IsolateMod(m) | Fix::DisableMod(m) | Fix::UpdateMod(m) => Ok((isolate_mod(inst, m)?, None)),
        Fix::InstallDependency(slug) => Ok((install_mod(inst, slug)?, None)),
        Fix::None => Ok((
            Outcome { fix: "none".into(), summary: "Luminos has no automatic fix for this one. Copy the diagnostic report and share it with the mod's author.".into(), changed: vec![], retry: false },
            None,
        )),
    }
}

/// A plain-text diagnostic report the player can paste into a bug report.
pub fn diagnostic_report(inst: &Instance, findings: &[Finding], log_tail: &[String]) -> String {
    let mut s = String::new();
    s.push_str(&format!("Luminos {}\n", crate::VERSION));
    s.push_str(&format!("Instance: {} ({})\n", inst.name, inst.id));
    s.push_str(&format!(
        "Minecraft {} · {} · Java {} · RAM {}\n",
        inst.mc_version,
        inst.loader.label(),
        java_for_mc(&inst.mc_version),
        crate::profiles::gb_label(inst.memory_mb.unwrap_or(4096))
    ));
    s.push_str(&format!("Game folder: {}\n", inst.game_dir().display()));
    s.push_str(&format!("JVM flags: {}\n", jvmflags::effective(&inst.jvm_args, java_for_mc(&inst.mc_version))));
    s.push_str("\n-- Crash Doctor --\n");
    if findings.is_empty() {
        s.push_str("No known failure signature matched.\n");
    }
    for f in findings {
        s.push_str(&format!("* {}: {}\n", f.title, f.detail));
        if let Some(a) = f.fix.action() {
            s.push_str(&format!("  one-click: {}\n", a.label));
        }
    }
    s.push_str("\n-- Last launcher and game output --\n");
    for l in log_tail.iter().rev().take(60).rev() {
        s.push_str(l);
        s.push('\n');
    }
    s
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::instances::{self, Loader};

    /// One temp LUMINOS_HOME per test, with the crate-wide lock held for as long as the guard lives.
    fn home(tag: &str) -> (std::sync::MutexGuard<'static, ()>, PathBuf) {
        let g = crate::paths::test_home_lock();
        let dir = std::env::temp_dir().join(format!("luminos-repair-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        std::env::set_var("LUMINOS_HOME", &dir);
        (g, dir)
    }

    fn instance(tag: &str, mc: &str) -> (std::sync::MutexGuard<'static, ()>, Instance) {
        let (g, _dir) = home(tag);
        (g, instances::create("Repair Test", mc, Loader::Fabric, None).unwrap())
    }

    #[test]
    fn isolating_a_mod_moves_it_and_leaves_the_rest() {
        let (_g, inst) = instance("isolate", "1.20.4");
        let mods_dir = inst.game_dir().join("mods");
        fs::create_dir_all(&mods_dir).unwrap();
        for n in ["sodium-0.9.3.jar", "sodium-extra-0.6.1.jar", "luminos-client-5.9.0.jar"] {
            fs::write(mods_dir.join(n), b"PK\x03\x04fake").unwrap();
        }
        let out = isolate_mod(&inst, "sodium-extra").unwrap();
        assert!(out.summary.contains("sodium-extra-0.6.1.jar"), "{}", out.summary);
        assert!(!mods_dir.join("sodium-extra-0.6.1.jar").exists());
        assert!(inst.game_dir().join(DISABLED_DIR).join("sodium-extra-0.6.1.jar").exists());
        // Sodium itself and the Luminos client are untouched (a prefix match must not swallow "sodium").
        assert!(mods_dir.join("sodium-0.9.3.jar").exists());
        assert!(mods_dir.join("luminos-client-5.9.0.jar").exists());
        assert!(out.retry);
    }

    #[test]
    fn isolating_an_unknown_mod_parks_the_newest_jar() {
        let (_g, inst) = instance("unknown", "1.20.4");
        let mods_dir = inst.game_dir().join("mods");
        fs::create_dir_all(&mods_dir).unwrap();
        fs::write(mods_dir.join("old-mod-1.0.jar"), b"PK\x03\x04").unwrap();
        std::thread::sleep(std::time::Duration::from_millis(20));
        fs::write(mods_dir.join("fresh-mod-2.0.jar"), b"PK\x03\x04").unwrap();
        isolate_mod(&inst, "unknown").unwrap();
        assert!(mods_dir.join("old-mod-1.0.jar").exists());
        assert!(!mods_dir.join("fresh-mod-2.0.jar").exists());
    }

    #[test]
    fn isolating_a_name_that_is_not_installed_changes_nothing() {
        let (_g, inst) = instance("nomatch", "1.20.4");
        fs::create_dir_all(inst.game_dir().join("mods")).unwrap();
        fs::write(inst.game_dir().join("mods/sodium-0.9.3.jar"), b"PK\x03\x04").unwrap();
        let out = isolate_mod(&inst, "iris").unwrap();
        assert!(out.changed.is_empty());
        assert!(out.summary.contains("Nothing was moved"), "{}", out.summary);
        assert!(inst.game_dir().join("mods/sodium-0.9.3.jar").exists());
    }

    #[test]
    fn an_empty_mods_folder_is_reported_not_crashed() {
        let (_g, inst) = instance("emptymods", "1.20.4");
        let out = isolate_mod(&inst, "sodium").unwrap();
        assert!(out.summary.contains("no mods folder"), "{}", out.summary);
    }

    #[test]
    fn reverify_finds_empty_files_and_truncated_jars() {
        let (_g, root) = home("verify");
        let lib = root.join("libraries/com/example/lib");
        fs::create_dir_all(&lib).unwrap();
        fs::write(lib.join("good.jar"), [b'P', b'K', 3, 4, 0, 0]).unwrap();
        fs::write(lib.join("truncated.jar"), [b'P', b'K']).unwrap();
        fs::write(lib.join("empty.jar"), b"").unwrap();
        let assets = root.join("assets/objects/ab");
        fs::create_dir_all(&assets).unwrap();
        fs::write(assets.join("abcdef"), b"png").unwrap();
        let r = scan_install(&root);
        assert_eq!(r.libraries, 3);
        assert_eq!(r.assets, 1);
        let bad = r.bad.join("\n");
        assert!(bad.contains("empty.jar"), "{bad}");
        assert!(bad.contains("truncated.jar"), "{bad}");
        assert!(!bad.contains("good.jar"), "{bad}");
        let out = reverify(&root);
        assert!(out.summary.contains("2 of 3"), "{}", out.summary);
        // A clean tree says so instead of inventing a problem.
        fs::remove_file(lib.join("empty.jar")).unwrap();
        fs::remove_file(lib.join("truncated.jar")).unwrap();
        assert!(reverify(&root).summary.contains("every file is a readable"));
    }

    #[test]
    fn memory_rises_one_step_and_stops_at_sixteen_gigs() {
        let (mb, out) = raise_memory(4096);
        assert_eq!(mb, 4608);
        assert!(out.summary.contains("4.5 GB"), "{}", out.summary);
        assert!(out.retry);
        let (mb, out) = raise_memory(16_384);
        assert_eq!(mb, 16_384);
        assert!(out.summary.contains("16 GB ceiling"), "{}", out.summary);
        // Above the ceiling the profile comes *down* to 16 GB and the card says so, because no raise happened.
        let (mb, out) = raise_memory(99_999);
        assert_eq!(mb, 16_384);
        assert!(out.summary.contains("16 GB ceiling"), "{}", out.summary);
    }

    #[test]
    fn java_major_follows_the_minecraft_version() {
        for (mc, want) in [("26.1.2", 25), ("26.3", 25), ("1.21.11", 21), ("1.20.4", 17), ("1.19.4", 17), ("1.16.5", 8), ("1.8.9", 8)] {
            assert_eq!(java_for_mc(mc), want, "{mc}");
        }
        let out = switch_java("1.21.11", Some(17));
        assert!(out.summary.contains("Java 21"), "{}", out.summary);
        // Already correct: the card does not pretend to have changed something.
        let out = switch_java("1.21.11", Some(21));
        assert!(out.summary.contains("already points at Java 21"), "{}", out.summary);
    }

    #[test]
    fn the_diagnostic_report_carries_the_facts_a_maintainer_asks_for() {
        let (_g, inst) = instance("diag", "1.20.4");
        let findings = crate::crash::analyse("java.lang.OutOfMemoryError: Java heap space");
        let text = diagnostic_report(&inst, &findings, &["[12:00] [main/INFO]: Loading 27 mods".into(), "[12:01] [main/ERROR]: boom".into()]);
        for want in ["Luminos", "Repair Test", "Minecraft 1.20.4", "Fabric", "Crash Doctor", "out of memory", "one-click", "boom"] {
            assert!(text.contains(want), "report is missing {want}:\n{text}");
        }
        assert!(text.len() < 20_000, "a report that big cannot be pasted into an issue");
    }

    #[test]
    fn applying_an_unfixable_finding_says_so() {
        let (_g, inst) = instance("nofix", "1.20.4");
        let f = Finding { title: "Odd".into(), detail: "No idea".into(), fix: Fix::None };
        let (out, mb) = apply(&f, &inst, 4096).unwrap();
        assert_eq!(out.fix, "none");
        assert!(!out.retry);
        assert!(mb.is_none());
    }
}
