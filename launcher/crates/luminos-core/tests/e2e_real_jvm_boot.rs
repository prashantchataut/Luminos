//! Real end-to-end boot: the live version list is fetched from Fabric Meta and Mojang, a Fabric instance is created, the real
//! Fabric Loader profile, libraries, vanilla client jar, assets and natives are downloaded into a temp directory, a real JVM is
//! spawned with the generated `@luminos-classpath.args`, and the JVM's own output must show Fabric's `KnotClient` starting Minecraft.
//!
//! Needs network access (and downloads a Java runtime if none fits). Without a display the game stops at graphics init, which is
//! after the lines asserted here.
//!   cargo test -p luminos-core --test e2e_real_jvm_boot -- --ignored --nocapture
//! Pin a version with `LUMINOS_E2E_VERSION=1.21.4`; reuse a Java with `LUMINOS_SMOKE_JAVA=/path/to/java`.
use luminos_core::{accounts::Account, config::Settings, download::Progress, instances, instances::Loader, launch, versions};
use std::time::{Duration, Instant};

#[test]
#[ignore]
fn test_e2e_real_fabric_jvm_boot() {
    // 1. Live 2026 version list.
    let catalog = versions::fetch_live().expect("live version list from meta.fabricmc.net + launchermeta.mojang.com");
    println!("version source: {}", catalog.source);
    for g in &catalog.groups {
        println!("  {}: {}", g.title, g.versions.iter().take(8).map(|v| v.id.as_str()).collect::<Vec<_>>().join(", "));
    }
    assert_eq!(catalog.source, "live");
    let version = std::env::var("LUMINOS_E2E_VERSION").unwrap_or_else(|_| catalog.recommended.clone());
    println!("booting Fabric on Minecraft {version} (recommended = {})", catalog.recommended);

    // 2. Fresh temp instance directory.
    let home = std::env::temp_dir().join(format!("luminos-e2e-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&home);
    std::env::set_var("LUMINOS_HOME", &home);
    let inst = instances::create("e2e", &version, Loader::Fabric, None).expect("create Fabric instance");

    // 3. Download Fabric profile + libraries + client jar + assets + natives; resolve Java.
    let mut settings = Settings::default();
    settings.java_path = std::env::var("LUMINOS_SMOKE_JAVA").ok();
    let prep = launch::prepare(&inst, &settings, &Progress::new()).expect("prepare (download libraries, assets, natives, Java)");
    println!("java: {} (major {})", prep.java.display(), prep.java_major);
    assert!(prep.classpath.iter().any(|p| p.to_string_lossy().contains("fabric-loader")), "Fabric Loader is not on the classpath");

    // 4. Spawn the real JVM, offline account (what the launcher falls back to without a sign-in).
    let h = launch::spawn(&inst, &settings, &Account::offline("E2ETest"), &prep).expect("spawn java KnotClient");
    let argfile = inst.game_dir().join("luminos-classpath.args");
    if prep.java_major >= 9 {
        let body = std::fs::read_to_string(&argfile).expect("luminos-classpath.args was not written");
        assert!(body.starts_with("-cp \""), "argfile does not start with -cp");
        println!("argfile: {} ({} bytes)", argfile.display(), body.len());
    }

    // 5. Read the JVM output until Fabric announces Minecraft (or it exits / times out).
    let deadline = Instant::now() + Duration::from_secs(240);
    let (mut loading, mut fabric) = (false, false);
    while Instant::now() < deadline {
        let tail = h.log_tail(600).join("\n");
        loading = tail.contains("Loading Minecraft");
        fabric = tail.contains("Fabric Loader");
        if loading && fabric {
            break;
        }
        if h.child.lock().unwrap().try_wait().ok().flatten().is_some() {
            std::thread::sleep(Duration::from_millis(600)); // let the reader threads drain
            let tail = h.log_tail(600).join("\n");
            loading = tail.contains("Loading Minecraft");
            fabric = tail.contains("Fabric Loader");
            break;
        }
        std::thread::sleep(Duration::from_millis(300));
    }
    let log = h.log_tail(60).join("\n");
    h.kill();
    println!("---- real JVM output (last 60 lines) ----\n{log}\n---- end ----");
    let line = h.log_tail(600).into_iter().find(|l| l.contains("Loading Minecraft")).unwrap_or_default();
    println!("BOOT LINE: {line}");
    assert!(loading, "JVM output never contained `Loading Minecraft`");
    assert!(fabric, "JVM output never contained `Fabric Loader`");
    let _ = std::fs::remove_dir_all(&home);
}
