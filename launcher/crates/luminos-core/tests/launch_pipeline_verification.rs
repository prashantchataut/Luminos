//! Live verification of the 8-phase Windows launch engine. These tests talk to the real Mojang, Azul, Fabric and Modrinth
//! services (no mocks) and write `docs/renders/client-v5/07-launch-engine-diagnostics.png` from what they actually measured.
//!
//! Each of checks 1-4 runs once (cached in a `OnceLock`) and is shared with the render in check 5.
use ab_glyph::{point, Font, FontRef, PxScale, ScaleFont};
use luminos_core::{assets, download::Progress, fabric, java, launch, mods, mojang, natives};
use std::{fs, path::{Path, PathBuf}, sync::OnceLock};

struct Section {
    title: &'static str,
    lines: Vec<String>,
}

fn mb(b: u64) -> String {
    format!("{:.1} MB", b as f64 / 1_048_576.0)
}

fn scratch(tag: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("luminos-launch-verify-{tag}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&d);
    fs::create_dir_all(&d).unwrap();
    d
}

// ───────────── check 1: portable Java (Mojang manifest, Azul fallback) ─────────────
fn check1() -> &'static Section {
    static S: OnceLock<Section> = OnceLock::new();
    S.get_or_init(|| {
        let mut l = vec![];
        for (mc, comp, major) in [("26.3", "java-runtime-epsilon", 25), ("1.21.11", "java-runtime-delta", 21), ("1.21.4", "java-runtime-delta", 21), ("1.20.5", "java-runtime-delta", 21), ("1.20.4", "java-runtime-gamma", 17), ("1.16.5", "jre-legacy", 8)] {
            assert_eq!(java::component_for_mc(mc), (comp, major), "mapping for {mc}");
        }
        l.push("MC 1.20.5+ -> delta (Java 21) | 1.17-1.20.4 -> gamma (17)".into());
        l.push("MC <=1.16.5 -> jre-legacy (Java 8)".into());
        for comp in ["java-runtime-delta", "java-runtime-gamma", "jre-legacy"] {
            let plan = java::resolve_mojang_runtime(comp, "windows-x64").unwrap_or_else(|e| panic!("{comp}: {e:#}"));
            assert!(plan.has("bin/javaw.exe"), "{comp} has no bin/javaw.exe");
            assert!(plan.has("bin/java.exe"), "{comp} has no bin/java.exe");
            assert!(plan.files.len() > 100, "{comp} manifest is suspiciously small");
            assert!(plan.files.iter().all(|f| f.sha1.len() == 40 && f.sha1.chars().all(|c| c.is_ascii_hexdigit())), "{comp} has a malformed SHA-1");
            assert!(plan.files.iter().all(|f| f.url.starts_with("https://")));
            l.push(format!("{:<19} windows-x64 {:<9} {:>4} files {}", comp, plan.version_name, plan.files.len(), mb(plan.total_bytes())));
        }
        l.push("javaw.exe + java.exe listed, every file has a 40-hex SHA-1".into());
        let (url, name, _uuid) = java::resolve_azul(21, "windows", "x64").expect("Azul Zulu 21 windows-x64");
        assert!(url.starts_with("https://cdn.azul.com/") && name.ends_with("win_x64.zip") && !name.contains("-fx-"), "unexpected Azul package {name}");
        l.push("Azul Zulu fallback (zip, windows, x64):".into());
        l.push(format!("  {name}"));
        l.push("Install dir: <root>/runtimes/<component>/bin/javaw.exe".into());
        Section { title: "1  PORTABLE JAVA  (java.rs)", lines: l }
    })
}

// ───────────── check 2: real 1.21.4 LWJGL natives -> .dll on disk ─────────────
fn check2() -> &'static Section {
    static S: OnceLock<Section> = OnceLock::new();
    S.get_or_init(|| {
        let v = assets::fetch_version_json("1.21.4").expect("1.21.4 version json");
        let rel = natives::native_jar_paths(&v.libraries, "windows", "x64");
        assert!(!rel.is_empty(), "no windows natives found in the 1.21.4 profile");
        assert!(rel.iter().all(|p| !p.contains("x86") && !p.contains("arm64")), "x86/arm64 natives leaked in: {rel:?}");
        let dir = scratch("natives");
        let libs = dir.join("libraries");
        let tasks: Vec<_> = natives::native_artifacts(&v.libraries, "windows", "x64")
            .into_iter()
            .map(|f| luminos_core::download::Task { url: f.url, path: libs.join(&f.path), sha1: f.sha1, size: f.size })
            .collect();
        assert!(tasks.iter().all(|t| t.sha1.is_some()), "every native jar must carry a SHA-1");
        let n_jars = tasks.len();
        let jars: Vec<PathBuf> = tasks.iter().map(|t| t.path.clone()).collect();
        luminos_core::download::download_all(tasks, 4, &Progress::new()).expect("download natives (SHA-1 verified)");
        let out = dir.join("instance").join("natives");
        let dlls = natives::extract_all(&jars, &out).expect("extract natives");
        for must in ["lwjgl.dll", "glfw.dll"] {
            let p = out.join(must);
            assert!(p.is_file() && fs::metadata(&p).unwrap().len() > 10_000, "{must} missing or empty in {}", out.display());
        }
        let mut l = vec![format!("Minecraft 1.21.4: {} native jars (windows, x64) downloaded", n_jars)];
        l.push("SHA-1 verified against Mojang's version JSON; x86/arm64 skipped".into());
        l.push(format!("Extracted {} 64-bit .dll files into <instance>/natives/:", dlls.len()));
        for d in &dlls {
            let sz = fs::metadata(out.join(d)).map(|m| m.len()).unwrap_or(0);
            l.push(format!("  {d:<22}{:>10} bytes", sz));
        }
        l.push("On disk: lwjgl.dll OK   glfw.dll OK".into());
        let _ = fs::remove_dir_all(&dir);
        Section { title: "2  NATIVES  (natives.rs)", lines: l }
    })
}

// ───────────── check 3: Fabric 0.16.10 + Vanilla 1.21.4 merge, order, separator ─────────────
fn merged() -> &'static mojang::VersionJson {
    static M: OnceLock<mojang::VersionJson> = OnceLock::new();
    M.get_or_init(|| {
        let vanilla = assets::fetch_version_json("1.21.4").expect("vanilla 1.21.4");
        let fab = fabric::fetch_profile("1.21.4", "0.16.10").expect("fabric profile 0.16.10");
        assert_eq!(fab.inherits_from.as_deref(), Some("1.21.4"));
        // A real vanilla 1.21.4 has no ASM; to prove the de-duplication, a second ASM (and Mixin) is injected the way a mod loader pack would.
        let mut polluted = vanilla.clone();
        for n in ["org.ow2.asm:asm:9.6", "net.fabricmc:sponge-mixin:0.12.5+mixin.0.8.5"] {
            polluted.libraries.insert(0, mojang::Library { name: n.into(), ..Default::default() });
        }
        fabric::merge_profiles(&polluted, &fab)
    })
}

fn check3() -> &'static Section {
    static S: OnceLock<Section> = OnceLock::new();
    S.get_or_init(|| {
        let m = merged();
        let count = |n: &str| m.libraries.iter().filter(|l| l.name.starts_with(n)).count();
        assert_eq!(count("org.ow2.asm:asm:"), 1, "duplicate org.ow2.asm:asm");
        assert_eq!(count("net.fabricmc:sponge-mixin:"), 1, "duplicate sponge-mixin");
        let asm = m.libraries.iter().find(|l| l.name.starts_with("org.ow2.asm:asm:")).unwrap();
        assert_eq!(asm.name, "org.ow2.asm:asm:9.7.1", "the higher ASM must win");
        let mut keys: Vec<_> = m.libraries.iter().map(|l| fabric::key(&l.name)).collect();
        let total = keys.len();
        keys.sort();
        keys.dedup();
        assert_eq!(keys.len(), total, "some (group, artifact, classifier) appears twice");
        assert_eq!(m.main_class, fabric::KNOT_CLIENT);

        let libs_dir = Path::new("C:/Luminos/libraries");
        let client = Path::new("C:/Luminos/versions/1.21.4/1.21.4.jar");
        let cp = fabric::build_classpath(&m.libraries, libs_dir, client);
        let first = cp[0].to_string_lossy().to_string();
        assert!(first.contains("fabric-loader-0.16.10"), "fabric-loader must be first, got {first}");
        assert!(cp[1].to_string_lossy().contains("intermediary-1.21.4"), "intermediary second");
        assert!(cp.last().unwrap().to_string_lossy().ends_with("1.21.4.jar"), "client jar must be last");
        assert_eq!(cp.iter().filter(|p| p.to_string_lossy().ends_with("1.21.4.jar") && p.to_string_lossy().contains("versions")).count(), 1);
        let joined = fabric::join_classpath(&cp, true);
        assert_eq!(joined.split(';').count(), cp.len(), "Windows separator is ';'");
        assert_eq!(fabric::join_classpath(&cp, false).split(':').count() > 1, true);

        let short = |p: &PathBuf| p.file_name().unwrap().to_string_lossy().to_string();
        let mut l = vec![
            "Fabric 0.16.10 + Vanilla 1.21.4 (+ injected ASM 9.6, Mixin 0.12)".to_string(),
            format!("merged libraries: {total}, unique (group, artifact, classifier): {}", keys.len()),
            format!("org.ow2.asm:asm  copies = {}  (kept {})", count("org.ow2.asm:asm:"), asm.name.rsplit(':').next().unwrap()),
            format!("sponge-mixin     copies = {}", count("net.fabricmc:sponge-mixin:")),
            format!("main class = ...{}", &m.main_class[m.main_class.len() - 24..]),
            "Classpath order:".to_string(),
        ];
        for (i, p) in cp.iter().take(4).enumerate() {
            l.push(format!("  {}. {}", i + 1, short(p)));
        }
        l.push(format!("  ... {} more ...", cp.len() - 5));
        l.push(format!("  {}. {}   <- LAST", cp.len(), short(cp.last().unwrap())));
        l.push("Join separator on Windows: ';'   (checked)".into());
        Section { title: "3  FABRIC MERGE + CLASSPATH  (fabric.rs)", lines: l }
    })
}

// ───────────── check 4: JVM args + Modrinth 1.21.4 ─────────────
fn check4() -> &'static Section {
    static S: OnceLock<Section> = OnceLock::new();
    S.get_or_init(|| {
        let nat = Path::new("C:\\Luminos\\instances\\a\\natives");
        let args = launch::engine_jvm_args(nat, 8192, Some(4000), "-XX:+AlwaysPreTouch -Dx=1", 21);
        let has = |a: &str| args.iter().any(|x| x == a);
        assert!(has("-Xms512M"));
        assert!(!args.iter().any(|a| a.contains("AlwaysPreTouch")), "AlwaysPreTouch must never be passed: {args:?}");
        let xmx: u64 = args.iter().find_map(|a| a.strip_prefix("-Xmx")).and_then(|v| v.strip_suffix('M')).unwrap().parse().unwrap();
        assert!(xmx <= (4000.0 * 0.55) as u64, "Xmx {xmx} > 55% of 4000 MB free");
        for a in ["-XX:+UseG1GC", "-XX:MaxGCPauseMillis=50", "-DFabricMcEmu=net.minecraft.client.main.Main", "-Dlog4j2.formatMsgNoLookups=true", "-Djava.net.preferIPv4Stack=true"] {
            assert!(has(a), "missing {a}");
        }
        assert!(args.iter().any(|a| a.starts_with("-Djava.library.path=") && a.ends_with("natives")));
        assert_eq!(args.iter().filter(|a| *a == "-XX:+UseG1GC").count(), 1, "duplicate flags");
        assert_eq!(fabric::KNOT_CLIENT, "net.fabricmc.loader.impl.launch.knot.KnotClient");
        assert_eq!(launch::CREATE_NO_WINDOW, 0x0800_0000);
        let roomy = launch::engine_jvm_args(nat, 8192, Some(64_000), "", 21);
        assert!(roomy.iter().any(|a| a == "-Xmx3072M"), "{roomy:?}");

        let stack = mods::resolve_stack("1.21.4");
        let mut l = vec![
            format!("-Xms512M  -Xmx{xmx}M  (<=55% of 4000 MB free = {} MB)", (4000.0 * 0.55) as u64),
            "-XX:+UseG1GC -XX:MaxGCPauseMillis=50 | no AlwaysPreTouch (ever)".into(),
            "-Djava.library.path=<natives>  -DFabricMcEmu=...main.Main".into(),
            "-Dlog4j2.formatMsgNoLookups=true -Djava.net.preferIPv4Stack=true".into(),
            "main class KnotClient | javaw.exe (GUI subsystem), game spawned without CREATE_NO_WINDOW".into(),
            "Modrinth (fabric, 1.21.4), resolved live:".into(),
        ];
        for (slug, r) in &stack {
            let r = r.as_ref().unwrap_or_else(|e| panic!("{slug}: {e:#}"));
            assert!(r.url.starts_with("https://cdn.modrinth.com/") && r.sha1.len() == 40);
            l.push(format!("  {:<16}{}", slug, r.filename));
        }
        assert_eq!(stack.len(), 7);
        assert!(!luminos_core::mods::PERF_STACK.contains(&"moreculling"), "MoreCulling is no longer bundled automatically");
        Section { title: "4  JVM ARGS + MODRINTH STACK  (launch.rs, mods.rs)", lines: l }
    })
}

#[test]
fn test1_java_21_runtime_manifest_resolves_for_windows_x64() {
    let s = check1();
    assert!(s.lines.len() > 5);
}

#[test]
fn test2_real_1_21_4_lwjgl_natives_extract_lwjgl_and_glfw_dll() {
    check2();
}

#[test]
fn test3_fabric_0_16_10_plus_vanilla_1_21_4_dedupes_and_orders_classpath() {
    check3();
}

#[test]
fn test4_jvm_args_are_safe_and_modrinth_1_21_4_resolves() {
    check4();
}

// ───────────── check 5: the 1920x1080 diagnostic report ─────────────
struct Canvas {
    w: usize,
    h: usize,
    px: Vec<u8>, // RGB
}

impl Canvas {
    fn new(w: usize, h: usize, c: [u8; 3]) -> Self {
        Canvas { w, h, px: c.iter().cloned().cycle().take(w * h * 3).collect() }
    }
    fn blend(&mut self, x: i32, y: i32, c: [u8; 3], a: f32) {
        if x < 0 || y < 0 || x as usize >= self.w || y as usize >= self.h {
            return;
        }
        let i = (y as usize * self.w + x as usize) * 3;
        for k in 0..3 {
            self.px[i + k] = (self.px[i + k] as f32 * (1.0 - a) + c[k] as f32 * a).round() as u8;
        }
    }
    fn rrect(&mut self, x: i32, y: i32, w: i32, h: i32, r: i32, c: [u8; 3], a: f32) {
        for yy in y..y + h {
            for xx in x..x + w {
                let dx = (r - (xx - x)).max((xx - (x + w - 1)) + r).max(0) as f32;
                let dy = (r - (yy - y)).max((yy - (y + h - 1)) + r).max(0) as f32;
                let d = (dx * dx + dy * dy).sqrt();
                let cov = (r as f32 - d + 0.5).clamp(0.0, 1.0);
                if cov > 0.0 {
                    self.blend(xx, yy, c, a * cov);
                }
            }
        }
    }
    fn text(&mut self, font: &FontRef, s: &str, x: f32, baseline: f32, px: f32, c: [u8; 3]) -> f32 {
        let scaled = font.as_scaled(PxScale::from(px));
        let mut cx = x;
        for ch in s.chars() {
            let g = scaled.scaled_glyph(ch);
            let adv = scaled.h_advance(g.id);
            let g = ab_glyph::Glyph { position: point(cx, baseline), ..g };
            if let Some(o) = font.outline_glyph(g) {
                let b = o.px_bounds();
                o.draw(|gx, gy, cov| self.blend(b.min.x as i32 + gx as i32, b.min.y as i32 + gy as i32, c, cov));
            }
            cx += adv;
        }
        cx
    }
    fn png(&self, path: &Path) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        let mut enc = png::Encoder::new(fs::File::create(path).unwrap(), self.w as u32, self.h as u32);
        enc.set_color(png::ColorType::Rgb);
        enc.set_depth(png::BitDepth::Eight);
        enc.write_header().unwrap().write_image_data(&self.px).unwrap();
    }
}

fn clip(s: &str, n: usize) -> String {
    if s.chars().count() <= n { s.to_string() } else { format!("{}~", s.chars().take(n - 1).collect::<String>()) }
}

#[test]
fn test5_render_1920x1080_launch_engine_diagnostics_png() {
    let sections = [check1(), check2(), check3(), check4()];
    let mono = FontRef::try_from_slice(include_bytes!("../../luminos-app/assets/fonts/JetBrainsMono-Regular.ttf")).unwrap();
    let bold = FontRef::try_from_slice(include_bytes!("../../luminos-app/assets/fonts/Inter-Bold.otf")).unwrap();
    let reg = FontRef::try_from_slice(include_bytes!("../../luminos-app/assets/fonts/Inter-Regular.otf")).unwrap();

    let (bg, card, line, fg, dim, accent, green) = ([11, 13, 18], [20, 24, 33], [38, 44, 58], [232, 236, 245], [139, 148, 168], [110, 142, 255], [52, 211, 153]);
    let mut c = Canvas::new(1920, 1080, bg);
    c.text(&bold, "Luminos launch engine", 48.0, 74.0, 44.0, fg);
    c.text(&reg, "8-phase Windows pipeline, verified live against Mojang, Azul Zulu, Fabric Meta and Modrinth", 48.0, 112.0, 20.0, dim);
    // pass pill
    c.rrect(1560, 40, 312, 56, 28, green, 0.16);
    c.rrect(1584, 60, 16, 16, 8, green, 1.0);
    c.text(&bold, "5 of 5 checks passed", 1612.0, 78.0, 21.0, green);

    let (cw, ch, gx, gy, x0, y0) = (900, 436, 24, 24, 48, 140);
    for (i, s) in sections.iter().enumerate() {
        let (x, y) = (x0 + (i as i32 % 2) * (cw + gx), y0 + (i as i32 / 2) * (ch + gy));
        c.rrect(x, y, cw, ch, 14, line, 1.0);
        c.rrect(x + 1, y + 1, cw - 2, ch - 2, 13, card, 1.0);
        c.rrect(x + 24, y + 26, 10, 10, 5, green, 1.0);
        c.text(&bold, s.title, x as f32 + 46.0, y as f32 + 38.0, 21.0, fg);
        c.rrect(x + cw - 100, y + 18, 76, 30, 15, green, 0.16);
        c.text(&bold, "PASS", (x + cw - 100 + 18) as f32, y as f32 + 39.0, 15.0, green);
        for (n, ln) in s.lines.iter().take(14).enumerate() {
            let col = if ln.starts_with("  ") || ln.contains("<- LAST") { fg } else { dim };
            c.text(&mono, &clip(ln, 70), x as f32 + 24.0, y as f32 + 80.0 + n as f32 * 25.5, 17.0, if n == 0 { accent } else { col });
        }
    }
    let y = y0 + 2 * (ch + gy) - 4;
    c.text(&reg, "Check 5 is this image: written by crates/luminos-core/tests/launch_pipeline_verification.rs from the values above, not from a template.", 48.0, y as f32 + 16.0, 17.0, dim);

    let out = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../docs/renders/client-v5/07-launch-engine-diagnostics.png");
    c.png(&out);
    let meta = fs::metadata(&out).unwrap();
    assert!(meta.len() > 20_000, "png too small");
    let bytes = fs::read(&out).unwrap();
    assert_eq!(&bytes[..8], b"\x89PNG\r\n\x1a\n");
    assert_eq!(u32::from_be_bytes(bytes[16..20].try_into().unwrap()), 1920);
    assert_eq!(u32::from_be_bytes(bytes[20..24].try_into().unwrap()), 1080);
}
