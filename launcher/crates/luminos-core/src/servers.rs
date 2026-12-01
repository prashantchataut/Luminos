//! Server hub: a saved server list plus a from-scratch Minecraft "Server List Ping" (no extra crates).
//!
//! Protocol (stable since 1.7): Handshake(next=1) → StatusRequest → StatusResponse(JSON) → Ping/Pong.
use crate::{paths, store};
use anyhow::{bail, Context, Result};
use serde::{Deserialize, Serialize};
use std::{
    io::{Read, Write},
    net::{TcpStream, ToSocketAddrs},
    time::{Duration, Instant},
};

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct SavedServer {
    pub name: String,
    /// `host` or `host:port`
    pub address: String,
    #[serde(default)]
    pub favorite: bool,
    /// Shown in the Quick-Play strip on Home, without opening the full list.
    #[serde(default)]
    pub pinned: bool,
    /// Last login probe result: "offline-ok" | "online-required" | "whitelisted" | ...
    #[serde(default)]
    pub login_mode: Option<String>,
    /// Instance id to quick-join with, if the user pinned one.
    #[serde(default)]
    pub instance: Option<String>,
}

#[derive(Serialize, Deserialize, Default)]
struct ServerFile {
    servers: Vec<SavedServer>,
}

#[derive(Clone, Debug, Default)]
pub struct Status {
    pub motd: String,
    pub online: u32,
    pub max: u32,
    pub version: String,
    pub protocol: i64,
    pub latency_ms: u64,
}

fn file() -> std::path::PathBuf {
    paths::root().join("servers.json")
}

pub fn load() -> Vec<SavedServer> {
    store::read_json::<ServerFile>(&file()).servers
}

pub fn save(list: &[SavedServer]) -> Result<()> {
    store::write_json(
        &file(),
        &ServerFile {
            servers: list.to_vec(),
        },
    )
}

/// Servers every install starts with, so the Quick-Play strip is never empty on a first run.
///
/// These are public community servers, published by their owners for players to join. The entry only carries a
/// name and an address; the live status on the card always comes from this machine's own ping, never from a
/// cached number, and an unreachable server says "Offline" instead of inventing a player count.
pub const SHOWCASE: &[(&str, &str, &str)] = &[
    ("Hypixel", "mc.hypixel.net", "the largest minigame network"),
    ("MCC Island", "play.mccisland.net", "MCC-style minigames"),
    ("Hoplite", "hoplite.gg", "competitive 1.8 duels"),
    ("Wynncraft", "play.wynncraft.com", "an MMO inside Minecraft"),
    ("CubeCraft", "play.cubecraft.net", "games for every version"),
];

/// The saved list with the showcase entries added to the end when the player has never saved one of them.
/// Returned entries carry `pinned: false`, so the showcase never silently takes over a player's own pins.
pub fn with_showcase(saved: &[SavedServer]) -> Vec<SavedServer> {
    let mut out = saved.to_vec();
    for (name, address, _) in SHOWCASE {
        let (h, p) = split_address(address);
        let exists = out.iter().any(|s| {
            let (sh, sp) = split_address(&s.address);
            sh.eq_ignore_ascii_case(&h) && sp == p
        });
        if !exists {
            out.push(SavedServer { name: name.to_string(), address: address.to_string(), favorite: false, pinned: false, login_mode: None, instance: None });
        }
    }
    out
}

/// Toggle a server in the Quick-Play strip and save the list. Returns the new pin state.
pub fn set_pinned(list: &mut Vec<SavedServer>, address: &str, pinned: bool) -> Result<bool> {
    let (h, p) = split_address(address);
    let mut found = false;
    for s in list.iter_mut() {
        let (sh, sp) = split_address(&s.address);
        if sh.eq_ignore_ascii_case(&h) && sp == p {
            s.pinned = pinned;
            found = true;
        }
    }
    if !found {
        bail!("{address} is not in the server list yet");
    }
    save(list)?;
    Ok(pinned)
}

/// The entries the Home strip shows: pinned ones first, then (while there are fewer than `min`) the showcase
/// servers, so the strip always has something to click.
pub fn quick_play(list: &[SavedServer], min: usize) -> Vec<SavedServer> {
    let mut out: Vec<SavedServer> = list.iter().filter(|s| s.pinned).cloned().collect();
    // `min` is the floor, not a cap: whatever the player pinned is always shown, then showcase entries fill the gap.
    let target = min.max(out.len());
    for s in with_showcase(list) {
        if out.len() >= target {
            break;
        }
        if !out.iter().any(|o| o.address.eq_ignore_ascii_case(&s.address)) {
            out.push(s);
        }
    }
    out
}

/// Split `host[:port]` (default 25565). IPv6 literals in `[::1]:25565` form are supported.
pub fn split_address(addr: &str) -> (String, u16) {
    let addr = addr.trim();
    if let Some(rest) = addr.strip_prefix('[') {
        if let Some((host, tail)) = rest.split_once(']') {
            let port = tail
                .strip_prefix(':')
                .and_then(|p| p.parse().ok())
                .unwrap_or(25565);
            return (host.to_string(), port);
        }
    }
    match addr.rsplit_once(':') {
        Some((h, p)) if !h.contains(':') => (h.to_string(), p.parse().unwrap_or(25565)),
        _ => (addr.to_string(), 25565),
    }
}

fn write_varint(out: &mut Vec<u8>, mut v: u32) {
    loop {
        let b = (v & 0x7f) as u8;
        v >>= 7;
        if v == 0 {
            out.push(b);
            break;
        }
        out.push(b | 0x80);
    }
}

fn read_varint<R: Read>(r: &mut R) -> Result<u32> {
    let (mut val, mut shift) = (0u32, 0);
    loop {
        let mut b = [0u8; 1];
        r.read_exact(&mut b)?;
        val |= u32::from(b[0] & 0x7f) << shift;
        if b[0] & 0x80 == 0 {
            return Ok(val);
        }
        shift += 7;
        if shift > 35 {
            bail!("VarInt too long");
        }
    }
}

fn packet(id: u8, body: &[u8]) -> Vec<u8> {
    let mut inner = vec![id];
    inner.extend_from_slice(body);
    let mut out = vec![];
    write_varint(&mut out, inner.len() as u32);
    out.extend(inner);
    out
}

/// Flatten a Minecraft chat component (string, or object with `text` + `extra`) into plain text.
pub fn flatten_chat(v: &serde_json::Value) -> String {
    match v {
        serde_json::Value::String(s) => s.clone(),
        serde_json::Value::Object(o) => {
            let mut s = o.get("text").map(flatten_chat).unwrap_or_default();
            if let Some(serde_json::Value::Array(extra)) = o.get("extra") {
                for e in extra {
                    s.push_str(&flatten_chat(e));
                }
            }
            s
        }
        serde_json::Value::Array(a) => a.iter().map(flatten_chat).collect(),
        _ => String::new(),
    }
}

/// Strip legacy `§x` formatting codes.
pub fn strip_formatting(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut it = s.chars();
    while let Some(c) = it.next() {
        if c == '§' {
            it.next();
        } else {
            out.push(c);
        }
    }
    out
}

pub fn parse_status(json: &str) -> Result<Status> {
    let v: serde_json::Value = serde_json::from_str(json).context("status JSON")?;
    Ok(Status {
        motd: strip_formatting(&v.get("description").map(flatten_chat).unwrap_or_default())
            .trim()
            .to_string(),
        online: v
            .pointer("/players/online")
            .and_then(|x| x.as_u64())
            .unwrap_or(0) as u32,
        max: v
            .pointer("/players/max")
            .and_then(|x| x.as_u64())
            .unwrap_or(0) as u32,
        version: v
            .pointer("/version/name")
            .and_then(|x| x.as_str())
            .unwrap_or("?")
            .to_string(),
        protocol: v
            .pointer("/version/protocol")
            .and_then(|x| x.as_i64())
            .unwrap_or(0),
        latency_ms: 0,
    })
}

/// One server as the Quick-Play strip shows it: the saved entry plus the live status of this moment.
#[derive(Serialize, Clone, Debug, Default)]
pub struct LiveServer {
    pub name: String,
    pub address: String,
    /// `online`, `offline` or `unchecked`.
    pub state: String,
    pub motd: String,
    pub online: u32,
    pub max: u32,
    pub version: String,
    pub latency_ms: u64,
    pub pinned: bool,
    /// Why it is offline, in plain language (`connecting: timed out`), or empty when it answered.
    pub note: String,
}

impl LiveServer {
    /// A never-reachable server: still shown, honest about it, with the address kept.
    pub fn offline(s: &SavedServer, why: &str) -> LiveServer {
        LiveServer {
            name: s.name.clone(),
            address: s.address.clone(),
            state: "offline".into(),
            motd: String::new(),
            online: 0,
            max: 0,
            version: String::new(),
            latency_ms: 0,
            pinned: s.pinned,
            note: clean_reason(why),
        }
    }

    pub fn online(s: &SavedServer, st: &Status) -> LiveServer {
        LiveServer {
            name: s.name.clone(),
            address: s.address.clone(),
            state: "online".into(),
            motd: st.motd.clone(),
            online: st.online,
            max: st.max,
            version: st.version.clone(),
            latency_ms: st.latency_ms,
            pinned: s.pinned,
            note: String::new(),
        }
    }
}

/// Turn a socket error into the half-sentence a card can show without a stack trace.
pub fn clean_reason(e: &str) -> String {
    let l = e.to_ascii_lowercase();
    if l.contains("timed out") || l.contains("timeout") {
        "The server did not answer in time.".into()
    } else if l.contains("refused") {
        "Nothing is listening on that port.".into()
    } else if l.contains("dns") || l.contains("resolving") || l.contains("no address") || l.contains("name or service") {
        "That host name did not resolve.".into()
    } else if l.contains("unreachable") || l.contains("network") {
        "The network could not reach it.".into()
    } else if l.contains("reset") {
        "The connection was closed while reading the status.".into()
    } else {
        "No status response.".into()
    }
}

/// Ping many servers at once (one short-lived thread each, hard-capped) and keep the input order.
///
/// Every entry comes back: a server that does not answer is `offline` with a reason, never a dropped row and never
/// an error the strip has to interpret. Blocking; call it from a worker thread.
pub fn ping_many(list: &[SavedServer]) -> Vec<LiveServer> {
    let slots: Vec<std::sync::Mutex<Option<LiveServer>>> = (0..list.len()).map(|_| std::sync::Mutex::new(None)).collect();
    std::thread::scope(|sc| {
        for (i, s) in list.iter().enumerate() {
            let slot = &slots[i];
            sc.spawn(move || {
                let live = match ping(&s.address) {
                    Ok(st) => LiveServer::online(s, &st),
                    Err(e) => LiveServer::offline(s, &format!("{e:#}")),
                };
                if let Ok(mut g) = slot.lock() {
                    *g = Some(live);
                }
            });
        }
    });
    slots
        .into_iter()
        .enumerate()
        .map(|(i, slot)| slot.into_inner().ok().flatten().unwrap_or_else(|| LiveServer::offline(&list[i], "The ping thread stopped.")))
        .collect()
}

/// Ping a server. Blocking; run it on a worker thread. SRV records are not resolved (yet).
pub fn ping(address: &str) -> Result<Status> {
    let (host, port) = split_address(address);
    let sock = (host.as_str(), port)
        .to_socket_addrs()
        .with_context(|| format!("resolving {host}"))?
        .next()
        .context("no address found")?;
    let mut s = TcpStream::connect_timeout(&sock, Duration::from_secs(5)).context("connecting")?;
    s.set_read_timeout(Some(Duration::from_secs(6)))?;
    s.set_write_timeout(Some(Duration::from_secs(6)))?;

    let mut hs = vec![];
    write_varint(&mut hs, 767); // protocol number only matters for the version check; status works with any
    write_varint(&mut hs, host.len() as u32);
    hs.extend_from_slice(host.as_bytes());
    hs.extend_from_slice(&port.to_be_bytes());
    write_varint(&mut hs, 1);
    s.write_all(&packet(0x00, &hs))?;
    s.write_all(&packet(0x00, &[]))?;

    let _len = read_varint(&mut s)?;
    let id = read_varint(&mut s)?;
    if id != 0 {
        bail!("unexpected packet id {id}");
    }
    let jlen = read_varint(&mut s)? as usize;
    if jlen > 4 * 1024 * 1024 {
        bail!("status response too large");
    }
    let mut buf = vec![0u8; jlen];
    s.read_exact(&mut buf)?;
    let mut status = parse_status(&String::from_utf8_lossy(&buf))?;

    // latency: Ping(0x01, i64) → Pong
    let t = Instant::now();
    s.write_all(&packet(0x01, &0x4c75_6d69_6e6f_7321_i64.to_be_bytes()))?;
    if read_varint(&mut s).is_ok() {
        status.latency_ms = t.elapsed().as_millis() as u64;
    }
    Ok(status)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn addresses() {
        assert_eq!(
            split_address("mc.example.com"),
            ("mc.example.com".into(), 25565)
        );
        assert_eq!(
            split_address("mc.example.com:25570"),
            ("mc.example.com".into(), 25570)
        );
        assert_eq!(split_address("[::1]:1234"), ("::1".into(), 1234));
    }

    #[test]
    fn varints_roundtrip() {
        for n in [0u32, 1, 127, 128, 255, 25565, 2_097_151, u32::MAX >> 4] {
            let mut b = vec![];
            write_varint(&mut b, n);
            assert_eq!(read_varint(&mut &b[..]).unwrap(), n);
        }
    }

    fn saved(name: &str, addr: &str, pinned: bool) -> SavedServer {
        SavedServer { name: name.into(), address: addr.into(), pinned, ..Default::default() }
    }

    #[test]
    fn quick_play_keeps_the_players_pins_first_then_fills_from_the_showcase() {
        let list = vec![saved("Mine", "play.mine.example", true), saved("Other", "alt.example", false)];
        let q = quick_play(&list, 4);
        assert_eq!(q[0].address, "play.mine.example");
        assert_eq!(q[0].name, "Mine");
        // Filled up to the minimum from the showcase, never past it, and never with a duplicate.
        assert_eq!(q.len(), 4);
        let addrs: Vec<String> = q.iter().map(|s| s.address.clone()).collect();
        let mut sorted = addrs.clone();
        sorted.sort();
        sorted.dedup();
        assert_eq!(sorted.len(), addrs.len(), "duplicate entries: {addrs:?}");
        assert!(addrs.contains(&"mc.hypixel.net".to_string()), "{addrs:?}");
        // With enough pins the showcase never appears.
        let many: Vec<SavedServer> = (0..5).map(|i| saved(&format!("s{i}"), &format!("s{i}.example"), true)).collect();
        let q = quick_play(&many, 4);
        assert_eq!(q.len(), 5);
        assert!(q.iter().all(|s| s.address.ends_with(".example") && !s.address.contains("hypixel")));
    }

    #[test]
    fn the_showcase_never_duplicates_a_saved_server() {
        let list = vec![saved("My Hypixel", "mc.hypixel.net:25565", false)];
        let all = with_showcase(&list);
        let hypixels = all.iter().filter(|s| s.address.to_ascii_lowercase().contains("hypixel")).count();
        assert_eq!(hypixels, 1, "{:?}", all.iter().map(|s| &s.address).collect::<Vec<_>>());
        // The player's own name for it wins.
        assert_eq!(all[0].name, "My Hypixel");
    }

    #[test]
    fn pinning_an_unknown_server_is_refused_and_a_known_one_is_saved() {
        let _g = crate::paths::test_home_lock();
        let dir = std::env::temp_dir().join(format!("luminos-servers-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::env::set_var("LUMINOS_HOME", &dir);
        let mut list = vec![saved("Mine", "play.mine.example:25566", false)];
        assert!(set_pinned(&mut list, "nowhere.example", true).is_err());
        assert!(set_pinned(&mut list, "play.mine.example:25566", true).unwrap());
        assert!(list[0].pinned);
        // It round-trips through the file.
        let back = load();
        assert!(back.iter().any(|s| s.address == "play.mine.example:25566" && s.pinned), "{back:?}");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn an_unreachable_server_is_reported_in_words_not_as_an_error() {
        let s = saved("Nowhere", "127.0.0.1:1", true);
        // Port 1 on loopback refuses immediately on every OS: no network and no flakiness in this test.
        let live = match ping("127.0.0.1:1") {
            Ok(st) => LiveServer::online(&s, &st),
            Err(e) => LiveServer::offline(&s, &format!("{e:#}")),
        };
        assert_eq!(live.state, "offline");
        assert_eq!(live.address, "127.0.0.1:1");
        assert!(live.pinned);
        assert!(!live.note.is_empty());
        assert!(!live.note.contains("os error"), "raw socket text leaked: {}", live.note);
        assert!(live.note.ends_with('.'), "{}", live.note);
        // ping_many keeps every row, in order, even when none of them answer.
        let out = ping_many(&[saved("a", "127.0.0.1:1", false), saved("b", "127.0.0.1:2", false)]);
        assert_eq!(out.len(), 2);
        assert_eq!(out[0].name, "a");
        assert_eq!(out[1].name, "b");
        assert!(out.iter().all(|l| l.state == "offline"));
    }

    #[test]
    fn status_json_parses_both_motd_styles() {
        let a = parse_status(r#"{"version":{"name":"1.21.4","protocol":769},"players":{"max":20,"online":3},"description":"§aHello §lWorld"}"#).unwrap();
        assert_eq!((a.motd.as_str(), a.online, a.max), ("Hello World", 3, 20));
        let b = parse_status(r#"{"description":{"text":"A","extra":[{"text":"B"},"C"]},"players":{"max":1,"online":0},"version":{"name":"x","protocol":1}}"#).unwrap();
        assert_eq!(b.motd, "ABC");
    }
}
