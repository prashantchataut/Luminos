//! Quick-Play servers: the strip on Home, the modal list, pinning, and the one-click join.
//!
//! The live status always comes from this machine's own TCP Server List Ping (`luminos_core::servers`), never from
//! a cached number, so an unreachable server says "offline" with a reason instead of a stale player count.
use crate::{blocking, err, R};
use luminos_core::{
    instances,
    quickplay::JoinArgs,
    servers::{self, LiveServer, SavedServer},
};
use serde_json::{json, Value};

fn live_json(l: &LiveServer) -> Value {
    json!({
        "name": l.name,
        "address": l.address,
        "state": l.state,
        "motd": l.motd,
        "online": l.online,
        "max": l.max,
        "version": l.version,
        "latency": l.latency_ms,
        "pinned": l.pinned,
        "note": l.note,
    })
}

fn saved_json(s: &SavedServer) -> Value {
    json!({ "name": s.name, "address": s.address, "pinned": s.pinned, "favorite": s.favorite, "instance": s.instance })
}

/// The Quick-Play strip: the player's pins first, then the showcase entries, each with its live status.
///
/// `targets` pings an ad-hoc list (the box in the modal) without saving it first. Without it the saved list is used
/// and filled from the showcase up to `min` (4 by default, which is what the Home strip shows).
#[tauri::command(rename_all = "camelCase")]
pub async fn ping_servers(targets: Option<Vec<String>>, min: Option<usize>) -> R<Value> {
    blocking(move || {
        let saved = servers::load();
        let list: Vec<SavedServer> = match targets {
            Some(t) => t
                .into_iter()
                .filter(|a| !a.trim().is_empty())
                .map(|address| {
                    let known = saved.iter().find(|s| s.address.eq_ignore_ascii_case(&address));
                    SavedServer {
                        name: known.map(|k| k.name.clone()).unwrap_or_else(|| address.clone()),
                        pinned: known.is_some_and(|k| k.pinned),
                        address,
                        ..Default::default()
                    }
                })
                .collect(),
            None => servers::quick_play(&saved, min.unwrap_or(4)),
        };
        let live = servers::ping_many(&list);
        let online = live.iter().filter(|l| l.state == "online").count();
        Ok(json!({
            "servers": live.iter().map(live_json).collect::<Vec<_>>(),
            "online": online,
            "checked": live.len(),
            "showcase": servers::SHOWCASE.iter().map(|(n, a, w)| json!({ "name": n, "address": a, "why": w })).collect::<Vec<_>>(),
        }))
    })
    .await
}

/// Everything in the server modal: the saved list with live status, plus the showcase catalogue.
#[tauri::command(rename_all = "camelCase")]
pub async fn servers_all() -> R<Value> {
    blocking(move || {
        let saved = servers::load();
        let list = servers::with_showcase(&saved);
        let live = servers::ping_many(&list);
        Ok(json!({
            "servers": live.iter().map(live_json).collect::<Vec<_>>(),
            "saved": saved.iter().map(saved_json).collect::<Vec<_>>(),
            "showcase": servers::SHOWCASE.iter().map(|(n, a, w)| json!({ "name": n, "address": a, "why": w })).collect::<Vec<_>>(),
            "online": live.iter().filter(|l| l.state == "online").count(),
        }))
    })
    .await
}

/// Pin or unpin a server. A showcase server the player pins becomes their own saved entry the first time.
#[tauri::command(rename_all = "camelCase")]
pub async fn pin_server(address: String, pinned: bool) -> R<Value> {
    blocking(move || {
        let address = address.trim().to_string();
        if address.is_empty() {
            return Err("A server needs an address, for example play.example.net.".to_string());
        }
        let mut list = servers::load();
        let known = list.iter().any(|s| s.address.eq_ignore_ascii_case(&address));
        if known {
            servers::set_pinned(&mut list, &address, pinned).map_err(err)?;
        } else {
            let name = servers::SHOWCASE
                .iter()
                .find(|(_, a, _)| a.eq_ignore_ascii_case(&address))
                .map(|(n, _, _)| n.to_string())
                .unwrap_or_else(|| address.clone());
            // A hand-typed address is validated by the same host check a `luminos://play` link uses.
            if !luminos_core::joinlink::valid_host(&address) {
                return Err("That does not look like a server address (use host or host:port).".to_string());
            }
            list.push(SavedServer { name, address: address.clone(), pinned, ..Default::default() });
            servers::save(&list).map_err(err)?;
        }
        Ok(json!({ "address": address, "pinned": pinned }))
    })
    .await
}

/// The exact command-line arguments a Quick Join would use, so the UI can show them (and tests can assert them).
#[tauri::command(rename_all = "camelCase")]
pub fn quick_join_args(mc: String, address: String) -> Value {
    let args: JoinArgs = luminos_core::quickplay::join_args(&mc, &address);
    json!({ "args": args.args(), "description": args.describe(), "mode": if luminos_core::launch::supports_quick_play(&mc) { "quickPlayMultiplayer" } else { "server" } })
}

/// Resolve a Quick Join in one call: the instance to start (already prepared for that Minecraft version, else the one
/// pinned for this server, else `None` so the launch path creates it) and the exact arguments it will use.
#[tauri::command(rename_all = "camelCase")]
pub fn quick_join_instance(mc: Option<String>, address: String) -> Value {
    let want = mc.unwrap_or_default();
    let list = instances::list();
    let pinned = servers::load()
        .into_iter()
        .find(|s| s.address.eq_ignore_ascii_case(&address))
        .and_then(|s| s.instance);
    let hit = pinned
        .and_then(|id| list.iter().find(|i| i.id == id))
        .or_else(|| if want.is_empty() { None } else { list.iter().find(|i| i.mc_version == want && i.loader == instances::Loader::Fabric) })
        .or_else(|| if want.is_empty() { None } else { list.iter().find(|i| i.mc_version == want) });
    // The version really used is the instance's own: a Quick Join must never claim 1.21.11 and start 1.20.4.
    let version = hit.map(|i| i.mc_version.clone()).filter(|v| !v.is_empty()).unwrap_or(want);
    let join = luminos_core::quickplay::join_args(&version, &address);
    json!({
        "instanceId": hit.map(|i| i.id.clone()),
        "mc": version,
        "args": join.args(),
        "description": join.describe(),
        "mode": if luminos_core::launch::supports_quick_play(&version) { "quickPlayMultiplayer" } else { "server" },
    })
}
