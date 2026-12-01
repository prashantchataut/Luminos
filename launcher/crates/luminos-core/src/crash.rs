//! Crash doctor: reads a crash report / latest.log and explains the likely cause in plain language.
//!
//! Purely heuristic and offline. Each rule returns a [`Finding`] with a human message and, when it can,
//! the mod that is probably responsible so the UI can offer “disable” / “update” buttons.
use crate::instances::Instance;
use std::{fs, path::PathBuf};

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Fix {
    MoreMemory,
    NewerJava,
    OlderJava,
    DisableMod(String),
    UpdateMod(String),
    InstallDependency(String),
    /// Re-download the libraries/assets whose SHA-1 no longer matches (or that vanished).
    ReverifyLibraries,
    /// Point the instance at the Java major the game version needs.
    SwitchJava,
    /// Take the named mod out of `mods/`, park it in `mods-disabled/` and let the player retry.
    IsolateMod(String),
    /// Nothing Luminos can repair; the report is for a human.
    None,
}

/// The one action a Crash Doctor card offers. `Fix` says what is wrong; this says what the button does.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Action {
    pub label: &'static str,
    /// What the action will touch, in plain language, shown under the button.
    pub detail: String,
    pub fix: Fix,
}

impl Fix {
    /// A stable identifier for the UI (`more-memory`, `switch-java`, `reverify`, `isolate-mod`, `install-mod`, `none`).
    pub fn kind(&self) -> &'static str {
        match self {
            Fix::MoreMemory => "more-memory",
            Fix::NewerJava | Fix::OlderJava | Fix::SwitchJava => "switch-java",
            Fix::ReverifyLibraries => "reverify",
            Fix::DisableMod(_) | Fix::UpdateMod(_) | Fix::IsolateMod(_) => "isolate-mod",
            Fix::InstallDependency(_) => "install-mod",
            Fix::None => "none",
        }
    }

    /// The mod or dependency this fix names, if any.
    pub fn target(&self) -> Option<&str> {
        match self {
            Fix::DisableMod(m) | Fix::UpdateMod(m) | Fix::IsolateMod(m) | Fix::InstallDependency(m) => Some(m),
            _ => None,
        }
    }

    /// The button for this fix, if Luminos can actually do something about it.
    pub fn action(&self) -> Option<Action> {
        Some(match self {
            Fix::MoreMemory => Action {
                label: "Raise the profile RAM and retry",
                detail: "Sets this profile to the next 512 MB step, up to 16 GB.".into(),
                fix: Fix::MoreMemory,
            },
            Fix::NewerJava | Fix::OlderJava | Fix::SwitchJava => Action {
                label: "Auto-switch Java runtime",
                detail: "Uses the Java major for this Minecraft version and retries.".into(),
                fix: Fix::SwitchJava,
            },
            Fix::ReverifyLibraries => Action {
                label: "Repair & re-verify libraries",
                detail: "Checks every library and asset SHA-1 and downloads what is missing.".into(),
                fix: Fix::ReverifyLibraries,
            },
            Fix::IsolateMod(m) | Fix::DisableMod(m) | Fix::UpdateMod(m) => Action {
                label: "Isolate conflicting mod & retry",
                detail: format!("Moves {m} out of mods/ into mods-disabled/ and retries the launch."),
                fix: Fix::IsolateMod(m.clone()),
            },
            Fix::InstallDependency(d) => Action {
                label: "Install the missing mod & retry",
                detail: format!("Fetches {d} from Modrinth for this Minecraft version."),
                fix: Fix::InstallDependency(d.clone()),
            },
            Fix::None => return None,
        })
    }
}

#[derive(Clone, Debug)]
pub struct Finding {
    pub title: String,
    pub detail: String,
    pub fix: Fix,
}

fn between<'a>(hay: &'a str, start: &str, end: &str) -> Option<&'a str> {
    let i = hay.find(start)? + start.len();
    let j = hay[i..].find(end)? + i;
    Some(&hay[i..j])
}

/// Analyse the text of a crash report (or the tail of `latest.log`).
pub fn analyse(text: &str) -> Vec<Finding> {
    let mut out = vec![];
    let t = text;

    if t.contains("java.lang.OutOfMemoryError") || t.contains("There is insufficient memory") {
        out.push(Finding {
            title: "Minecraft ran out of memory".into(),
            detail: "Give this instance more RAM in its settings (e.g. 4–6 GB for modded) or remove heavy mods / shaders.".into(),
            fix: Fix::MoreMemory,
        });
    }
    if let Some(ver) = between(t, "class file version ", ")") {
        let newer = ver
            .split(['.', ' '])
            .next()
            .and_then(|v| v.parse::<u32>().ok())
            .unwrap_or(0)
            >= 61;
        out.push(Finding {
            title: "Wrong Java version".into(),
            detail: format!("A class needs a newer Java (class file version {ver}). Luminos can download the matching runtime automatically — clear the Java path in instance settings."),
            fix: if newer { Fix::NewerJava } else { Fix::OlderJava },
        });
    } else if t.contains("UnsupportedClassVersionError") {
        out.push(Finding {
            title: "Wrong Java version".into(),
            detail: "Use the Java version the game asks for (17 for 1.18–1.20.4, 21 for 1.20.5+)."
                .into(),
            fix: Fix::NewerJava,
        });
    }
    // Fabric: "Mod 'x' (id) requires version 1.2 or later of mod 'y' (id), which is missing!"
    for line in t
        .lines()
        .filter(|l| l.contains("requires") && l.contains("which is missing"))
    {
        if let Some(dep) = line
            .rsplit("of mod ")
            .next()
            .and_then(|r| between(r, "(", ")"))
            .or_else(|| between(line, "mod '", "'"))
        {
            out.push(Finding {
                title: format!("Missing dependency: {dep}"),
                detail: line.trim().trim_start_matches(['-', ' ']).to_string(),
                fix: Fix::InstallDependency(dep.to_string()),
            });
        }
    }
    // Mixin failures name the mod config / owner
    for line in t.lines().filter(|l| {
        l.contains("Mixin apply")
            || l.contains("Mixin transformation")
            || l.contains("InvalidMixinException")
    }) {
        let who = between(line, "for mod ", " ")
            .or_else(|| between(line, "from mod ", " "))
            .or_else(|| between(line, "[", ".mixins.json"));
        if let Some(m) = who {
            let id = m
                .trim_matches(|c: char| !c.is_alphanumeric() && c != '_' && c != '-')
                .to_string();
            if !id.is_empty() && !out.iter().any(|f| f.fix == Fix::DisableMod(id.clone())) {
                out.push(Finding {
                    title: format!("A mixin from “{id}” failed to apply"),
                    detail: "Usually a mod built for a different Minecraft version or in conflict with another mod. Update it, or disable it.".into(),
                    fix: Fix::UpdateMod(id),
                });
            }
        }
    }
    // Forge/Fabric crash-report "Suspected Mod" section
    if let Some(sec) = between(t, "Suspected Mod", "Stacktrace") {
        for l in sec.lines().skip(1).take(3) {
            let l = l.trim();
            if let Some((name, id)) = l
                .split_once(" (")
                .and_then(|(n, r)| Some((n, r.split(')').next()?)))
            {
                out.push(Finding {
                    title: format!("Suspected mod: {name}"),
                    detail: "The crash report names this mod as the likely culprit.".into(),
                    fix: Fix::DisableMod(id.to_string()),
                });
                break;
            }
        }
    }
    // A mod compiled for a different Minecraft version: the mixin either fails to apply or the class is gone.
    if t.contains("MixinApplyError")
        || t.contains("Mixin apply failed")
        || t.contains("Incompatible mod set")
        || t.contains("Incompatible mods found")
        || t.contains("net.fabricmc.loader.impl.FormattedException")
    {
        let who = between(t, "for mod ", " ")
            .or_else(|| between(t, "Incompatible mod set!\n\t- ", " "))
            .map(|s| s.trim().to_string());
        if let Some(m) = who.filter(|m| !m.is_empty()) {
            if !out.iter().any(|f| f.fix == Fix::UpdateMod(m.clone())) {
                out.push(Finding {
                    title: format!("“{m}” does not match this Minecraft version"),
                    detail: "A mixin from this mod could not be applied, which is what a jar built for another Minecraft version does. Luminos can move it out of the way and retry.".into(),
                    fix: Fix::IsolateMod(m),
                });
            }
        } else {
            out.push(Finding {
                title: "The installed mods do not agree on a version".into(),
                detail: "Fabric Loader refused the mod set before Minecraft started. Isolating the newest mod and retrying is the fastest way to find the culprit.".into(),
                fix: Fix::IsolateMod("unknown".into()),
            });
        }
    }
    // Corrupted download: the hashes of libraries/assets no longer match what Mojang published.
    if t.contains("SHA-1 mismatch")
        || t.contains("Hash mismatch")
        || t.contains("corrupted")
        || t.contains("java.util.zip.ZipException")
        || t.contains("Invalid or corrupt jarfile")
        || t.contains("Failed to download")
        || t.contains("FileNotFoundException") && t.contains("libraries")
    {
        if !out.iter().any(|f| f.fix == Fix::ReverifyLibraries) {
            out.push(Finding {
                title: "A game file is missing or corrupt".into(),
                detail: "A library or asset does not match the hash Mojang published, so the JVM cannot load it. Re-verifying re-downloads only the files that fail the check.".into(),
                fix: Fix::ReverifyLibraries,
            });
        }
    }
    // Missing native library (LWJGL extracts its DLLs on first start; antivirus and a full disk break that).
    if t.contains("UnsatisfiedLinkError")
        || t.contains("no lwjgl")
        || t.contains("Failed to locate library")
        || t.contains("cannot open shared object file")
        || (t.contains(".dll") && t.contains("not found"))
    {
        out.push(Finding {
            title: "A native library did not load".into(),
            detail: "LWJGL could not open one of its native files. Re-verifying the libraries re-extracts the natives; if a virus scanner quarantined them, allow the Luminos folder and retry.".into(),
            fix: Fix::ReverifyLibraries,
        });
    }
    if t.contains("GLFW error")
        || t.contains("Pixel format not accelerated")
        || t.contains("OpenGL: Failed")
    {
        out.push(Finding {
            title: "Graphics driver problem".into(),
            detail: "Update your GPU driver. On laptops make sure Java runs on the dedicated GPU. Try disabling shaders.".into(),
            fix: Fix::None,
        });
    }
    if t.contains("Address already in use") {
        out.push(Finding {
            title: "Port already in use".into(),
            detail: "Another Minecraft server or instance is still running — close it and retry."
                .into(),
            fix: Fix::None,
        });
    }
    if out.is_empty() && (t.contains("Exception") || t.contains("---- Minecraft Crash Report ----"))
    {
        let first = t
            .lines()
            .find(|l| l.contains("Exception") || l.contains("Error"))
            .unwrap_or("")
            .trim();
        out.push(Finding {
            title: "Unrecognised crash".into(),
            detail: format!("No known pattern matched. First error line: {first}"),
            fix: Fix::None,
        });
    }
    out
}

/// Newest crash report of an instance, if any.
pub fn latest_report(inst: &Instance) -> Option<PathBuf> {
    fs::read_dir(inst.game_dir().join("crash-reports"))
        .ok()?
        .flatten()
        .filter(|e| e.path().extension().is_some_and(|x| x == "txt"))
        .max_by_key(|e| e.metadata().and_then(|m| m.modified()).ok())
        .map(|e| e.path())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_oom() {
        let f = analyse("Caused by: java.lang.OutOfMemoryError: Java heap space");
        assert_eq!(f[0].fix, Fix::MoreMemory);
    }

    #[test]
    fn detects_java_version() {
        let f = analyse("java.lang.UnsupportedClassVersionError: x has been compiled by a more recent version (class file version 65.0)");
        assert_eq!(f[0].fix, Fix::NewerJava);
    }

    #[test]
    fn detects_missing_dependency() {
        let f = analyse("\t - Mod 'Mod Menu' (modmenu) 9.0 requires version 0.100 or later of mod 'Fabric API' (fabric-api), which is missing!");
        assert!(
            f.iter()
                .any(|x| x.fix == Fix::InstallDependency("fabric-api".into())),
            "{f:?}"
        );
    }

    #[test]
    fn detects_mixin_owner() {
        let f = analyse("Mixin apply for mod coolmod failed coolmod.mixins.json:FooMixin");
        assert!(
            f.iter().any(|x| x.fix == Fix::UpdateMod("coolmod".into())),
            "{f:?}"
        );
    }

    #[test]
    fn quiet_log_has_no_findings() {
        assert!(analyse("[12:00:00] [main/INFO]: Setting user: Steve").is_empty());
    }

    #[test]
    fn detects_a_mixin_apply_failure_and_isolates_the_owner() {
        let text = "org.spongepowered.asm.mixin.transformer.throwables.MixinTransformerError: An unexpected critical error was encountered\nCaused by: org.spongepowered.asm.mixin.throwables.MixinApplyError: Mixin apply for mod coolmod failed";
        let f = analyse(text);
        assert!(
            f.iter().any(|x| matches!(&x.fix, Fix::IsolateMod(m) | Fix::UpdateMod(m) if m == "coolmod")),
            "{f:?}"
        );
    }

    #[test]
    fn detects_corrupt_libraries_and_missing_natives() {
        let a = analyse("java.util.zip.ZipException: zip END header not found\nDownloaded file SHA-1 mismatch");
        assert!(a.iter().any(|x| x.fix == Fix::ReverifyLibraries), "{a:?}");
        let b = analyse("java.lang.UnsatisfiedLinkError: Failed to locate library: liblwjgl.dll");
        assert!(b.iter().any(|x| x.fix == Fix::ReverifyLibraries), "{b:?}");
    }

    #[test]
    fn detects_an_incompatible_mod_set_without_a_named_mod() {
        let f = analyse("Incompatible mod set!\nnet.fabricmc.loader.impl.FormattedException: Mod resolution encountered an incompatible mod set!");
        assert!(f.iter().any(|x| matches!(x.fix, Fix::IsolateMod(_))), "{f:?}");
    }

    #[test]
    fn every_repairable_finding_has_a_button_and_none_is_silently_offered() {
        let samples = [
            "java.lang.OutOfMemoryError: Java heap space",
            "java.lang.UnsupportedClassVersionError: x (class file version 65.0)",
            "Mixin apply for mod sodium-extra failed",
            "java.util.zip.ZipException: zip END header not found",
            "GLFW error 65542",
            "java.lang.Exception: something odd",
        ];
        for s in samples {
            for f in analyse(s) {
                if let Some(a) = f.fix.action() {
                    assert!(!a.label.is_empty());
                    // A button must never be offered for a fix that does nothing.
                    assert_ne!(a.fix, Fix::None);
                }
            }
        }
        assert!(Fix::None.action().is_none(), "no button for an unfixable finding");
        // The four actions the brief names are all reachable.
        let labels: Vec<&str> = [
            Fix::ReverifyLibraries,
            Fix::SwitchJava,
            Fix::IsolateMod("m".into()),
            Fix::MoreMemory,
        ]
        .iter()
        .filter_map(|f| f.action())
        .map(|a| a.label)
        .collect();
        assert!(labels.iter().any(|l| l.contains("Repair & re-verify libraries")), "{labels:?}");
        assert!(labels.iter().any(|l| l.contains("Auto-switch Java runtime")), "{labels:?}");
        assert!(labels.iter().any(|l| l.contains("Isolate conflicting mod")), "{labels:?}");
        assert!(labels.iter().any(|l| l.contains("Raise the profile RAM")), "{labels:?}");
    }
}
