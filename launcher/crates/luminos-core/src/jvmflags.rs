//! JVM flag presets shared by the Profile Manager and the launcher settings.
//!
//! * Java 21+ → Generational ZGC (low pause, great for modern Minecraft).
//! * Java 17 and older → Aikar-style tuned G1GC.
//!
//! An empty `jvm_args` setting means "auto": Luminos picks the right preset for the Java it launches with.

/// The previous hard-coded default; treated as "auto" so existing installs get the upgrade.
pub const LEGACY_DEFAULT: &str = "-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 -XX:+UnlockExperimentalVMOptions -XX:+DisableExplicitGC";

/// Luminos default: G1 with a 50 ms pause target and 8 MB regions. NEVER add AlwaysPreTouch: it commits the whole heap at launch
/// and crashes the JVM on Windows machines with little free memory (hs_err_pid, os::commit_memory).
const LUMINOS_V4: &str = "-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=50 -XX:+UnlockExperimentalVMOptions -XX:+DisableExplicitGC -XX:G1NewSizePercent=30 -XX:G1MaxNewSizePercent=40 -XX:G1HeapRegionSize=8M -XX:G1ReservePercent=20";

/// The 2.x preset, kept for reference and for users who paste it by hand.
#[allow(dead_code)]
const AIKAR: &str = "-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=130 -XX:+UnlockExperimentalVMOptions -XX:+DisableExplicitGC -XX:G1NewSizePercent=25 -XX:G1MaxNewSizePercent=40 -XX:G1ReservePercent=20 -XX:G1HeapRegionSize=8M -XX:InitiatingHeapOccupancyPercent=15 -XX:SurvivorRatio=32 -XX:+PerfDisableSharedMem -XX:MaxTenuringThreshold=1";

#[allow(dead_code)]
const ZGC: &str = "-XX:+UseZGC -XX:+ZGenerational -XX:+DisableExplicitGC";

/// A one-click flag set a profile can carry. The names are the ones the launcher shows; `flags()` is what reaches the JVM.
///
/// Serde uses the same spellings `id()` and `parse()` use, so a profile written by this launcher can be read back by
/// it (and by a human), instead of depending on the variant name.
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum FlagPreset {
    /// The Luminos default: balanced G1, no experimental flags.
    Balanced,
    /// Competitive: the shortest GC pauses G1 can hold without pre-touching the heap.
    Competitive,
    /// Modded: a huge young generation, because a heavy pack allocates hundreds of MB a second.
    Heavy,
    /// The player pasted their own flags; `Profile::jvm_args` wins over any preset.
    Custom,
}

impl FlagPreset {
    pub const ALL: [FlagPreset; 4] = [
        FlagPreset::Balanced,
        FlagPreset::Competitive,
        FlagPreset::Heavy,
        FlagPreset::Custom,
    ];

    pub fn id(self) -> &'static str {
        match self {
            FlagPreset::Balanced => "balanced",
            FlagPreset::Competitive => "competitive",
            FlagPreset::Heavy => "heavy",
            FlagPreset::Custom => "custom",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            FlagPreset::Balanced => "Balanced (Luminos default)",
            FlagPreset::Competitive => "Competitive (lowest pauses)",
            FlagPreset::Heavy => "Modded (large young generation)",
            FlagPreset::Custom => "Custom flags",
        }
    }

    pub fn parse(s: &str) -> Option<FlagPreset> {
        Self::ALL.into_iter().find(|p| p.id() == s.trim().to_ascii_lowercase())
    }

    /// The flags for this preset. `Custom` returns an empty string: the profile's own `jvm_args` is used instead.
    pub fn flags(self) -> &'static str {
        match self {
            FlagPreset::Balanced => "",
            FlagPreset::Competitive => "-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=25 -XX:+UnlockExperimentalVMOptions -XX:+DisableExplicitGC -XX:G1NewSizePercent=20 -XX:G1MaxNewSizePercent=30 -XX:G1HeapRegionSize=8M -XX:G1ReservePercent=25 -XX:SurvivorRatio=16",
            FlagPreset::Heavy => "-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=80 -XX:+UnlockExperimentalVMOptions -XX:+DisableExplicitGC -XX:G1NewSizePercent=40 -XX:G1MaxNewSizePercent=50 -XX:G1HeapRegionSize=16M -XX:G1ReservePercent=15 -XX:G1MixedGCLiveThresholdPercent=90",
            FlagPreset::Custom => "",
        }
    }
}

/// Flags recommended for a given Java major version.
pub fn recommended(_java_major: u32) -> &'static str {
    // G1 is the safest default on every Java (ZGC costs extra CPU on 4-core laptops and its flags
    // changed in JDK 24). Power users can paste the ZGC preset from the settings page.
    let _ = ZGC;
    LUMINOS_V4
}

/// Resolve the effective base flags from the user's setting.
pub fn effective(setting: &str, java_major: u32) -> String {
    let s = setting.trim();
    if s.is_empty() || s == LEGACY_DEFAULT {
        recommended(java_major).to_string()
    } else {
        s.to_string()
    }
}

/// Flags to hand to the JVM for a profile: the profile's custom flags when it has any, then its preset,
/// then the launcher-wide setting. `AlwaysPreTouch` is always stripped, because committing the whole heap
/// at launch is what crashes the JVM on a Windows machine with little free memory.
pub fn resolve(profile_args: &str, preset: FlagPreset, setting: &str, java_major: u32) -> String {
    let picked = {
        let own = profile_args.trim();
        if !own.is_empty() {
            own.to_string()
        } else {
            let p = preset.flags();
            if p.is_empty() {
                effective(setting, java_major)
            } else {
                p.to_string()
            }
        }
    };
    picked
        .split_whitespace()
        .filter(|a| !a.contains("AlwaysPreTouch"))
        .collect::<Vec<_>>()
        .join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn picks_by_java_version() {
        assert!(recommended(21).contains("UseG1GC"));
        assert!(recommended(17).contains("UseG1GC"));
        assert!(recommended(8).contains("G1NewSizePercent"));
        // 4.2.0: the heap is NOT pre-touched (it crashed the JVM on Windows) and the pause target is 50 ms
        assert!(!recommended(21).contains("AlwaysPreTouch"));
        assert!(!recommended(8).contains("AlwaysPreTouch"));
        assert!(!ZGC.contains("AlwaysPreTouch"));
        assert!(recommended(21).contains("MaxGCPauseMillis=50"));
    }

    #[test]
    fn user_flags_win_and_legacy_default_upgrades() {
        assert_eq!(effective("-Dfoo=1", 21), "-Dfoo=1");
        assert!(effective("", 21).contains("G1"));
        assert!(effective(LEGACY_DEFAULT, 17).contains("G1HeapRegionSize=8M"));
    }

    #[test]
    fn every_preset_is_addressable_and_pretouch_free() {
        for p in FlagPreset::ALL {
            assert_eq!(FlagPreset::parse(p.id()), Some(p), "{p:?}");
            assert!(!p.flags().contains("AlwaysPreTouch"));
        }
        assert_eq!(FlagPreset::parse("nonsense"), None);
        // Unknown text never resolves to a preset; it falls back to the balanced default.
        assert_eq!(FlagPreset::Balanced.flags(), "");
    }

    #[test]
    fn resolve_prefers_profile_then_preset_then_setting() {
        // A profile's own flags beat everything, and AlwaysPreTouch never survives.
        let r = resolve("-XX:+AlwaysPreTouch -XX:MaxGCPauseMillis=30", FlagPreset::Competitive, "", 21);
        assert_eq!(r, "-XX:MaxGCPauseMillis=30");
        // A preset beats the launcher-wide setting.
        let r = resolve("", FlagPreset::Competitive, "-Dfrom=setting", 21);
        assert!(r.contains("MaxGCPauseMillis=25") && !r.contains("from=setting"), "{r}");
        // Balanced (empty preset) falls through to the launcher setting, then to the engine default.
        assert_eq!(resolve("", FlagPreset::Balanced, "-Dfrom=setting", 21), "-Dfrom=setting");
        assert!(resolve("", FlagPreset::Balanced, "", 21).contains("G1HeapRegionSize=8M"));
    }
}
