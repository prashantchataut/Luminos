//! Microsoft / Xbox sign-in using the OAuth **device-code** flow (works without a browser embedded in the app).
//!
//! Chain: Microsoft token → Xbox Live → XSTS → Minecraft services → profile.
//!
//! You must register a (free) Azure app of type “public client / mobile & desktop” with device-code flow enabled and
//! Minecraft services permission, then provide its id via the `LUMINOS_MS_CLIENT_ID` env var or `settings.ms_client_id`.
//! With no id configured, Luminos falls back to the public Minecraft Launcher client id ([`LAUNCHER_CLIENT_ID`]) and the
//! legacy `login.live.com` endpoint (scope `service::user.auth.xboxlive.com::MBI_SSL`, Xbox ticket `t=`), which is what the
//! 5.7.0 embedded sign-in window and paste-the-address flow use. That id belongs to Mojang's launcher application, so
//! Microsoft's consent page names it; set `LUMINOS_MS_CLIENT_ID` to your own Azure app to get the Azure v2 flow instead.
//!
//! Status: UNVERIFIED end to end. The pure parts are unit-tested and tokens are saved through `secrets`; the network chain needs an Azure client id (docs/MICROSOFT_AUTH.md) and has not been run with a real account.
use crate::http;
use anyhow::{bail, Context, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::time::{Duration, Instant};

const DEVICE: &str = "https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode";
const TOKEN: &str = "https://login.microsoftonline.com/consumers/oauth2/v2.0/token";
const SCOPE: &str = "XboxLive.signin offline_access";

/// The Azure public-client application id used for Microsoft sign-in. Order: runtime override, the id CI embedded at build
/// time, then the id the player saved in Settings (Luminos never borrows another app's identity: Microsoft shows this app's
/// name on its consent page, so it has to be a Luminos / user-registered application).
pub fn client_id() -> Option<String> {
    Some(
        std::env::var("LUMINOS_MS_CLIENT_ID")
            .ok()
            .or_else(|| option_env!("LUMINOS_MS_CLIENT_ID").map(str::to_string))
            .or_else(|| crate::config::Settings::load().ms_client_id)
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| LAUNCHER_CLIENT_ID.to_string()),
    )
}

/// Public client id of the Minecraft Launcher application (v5.7.0 default; override with `LUMINOS_MS_CLIENT_ID`).
pub const LAUNCHER_CLIENT_ID: &str = "00000000402b5328";
const LIVE_AUTHORIZE: &str = "https://login.live.com/oauth20_authorize.srf";
const LIVE_TOKEN: &str = "https://login.live.com/oauth20_token.srf";
/// Scope of the legacy flow: a ticket Xbox Live accepts directly as `RpsTicket = t=<access token>`.
pub const LIVE_SCOPE: &str = "service::user.auth.xboxlive.com::MBI_SSL";

/// The launcher application id only works with the legacy `login.live.com` endpoints; any other id is an Azure app.
pub fn is_legacy(client_id: &str) -> bool {
    client_id.trim().eq_ignore_ascii_case(LAUNCHER_CLIENT_ID)
}

fn token_url(client_id: &str) -> &'static str {
    if is_legacy(client_id) {
        LIVE_TOKEN
    } else {
        TOKEN
    }
}
fn scope_for(client_id: &str) -> &'static str {
    if is_legacy(client_id) {
        LIVE_SCOPE
    } else {
        SCOPE
    }
}
/// `t=` for tickets minted by `login.live.com`, `d=` for Azure v2 tokens.
pub fn rps_prefix(client_id: &str) -> &'static str {
    if is_legacy(client_id) {
        "t="
    } else {
        "d="
    }
}

const AUTHORIZE: &str = "https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize";
/// Redirect target of the browser sign-in. It is a blank Microsoft page whose address carries `?code=...`.
pub const DESKTOP_REDIRECT: &str = "https://login.live.com/oauth20_desktop.srf";

fn pct(s: &str) -> String {
    let mut o = String::new();
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) {
            o.push(b as char);
        } else {
            o.push_str(&format!("%{b:02X}"));
        }
    }
    o
}

/// The Microsoft sign-in page for the browser (authorization-code flow). The player signs in, lands on a blank page and
/// pastes that page's address back into Luminos ([`code_from_redirect`]).
pub fn authorize_url(client_id: &str) -> String {
    if is_legacy(client_id) {
        return format!(
            "{LIVE_AUTHORIZE}?client_id={}&response_type=code&scope={}&redirect_uri={}",
            pct(client_id),
            pct(LIVE_SCOPE),
            pct(DESKTOP_REDIRECT)
        );
    }
    format!(
        "{AUTHORIZE}?client_id={}&response_type=code&redirect_uri={}&scope={}&prompt=select_account",
        pct(client_id),
        pct(DESKTOP_REDIRECT),
        pct(SCOPE)
    )
}

/// Pull the authorization code out of whatever the player pasted: the whole redirected address
/// (`https://login.live.com/oauth20_desktop.srf?code=...&lc=1033`), just its query string, or the bare code.
pub fn code_from_redirect(pasted: &str) -> Result<String> {
    let t = pasted.trim().trim_matches('"');
    anyhow::ensure!(
        !t.is_empty(),
        "Paste the address of the page you landed on after signing in."
    );
    if let Some(i) = t.find("error=") {
        let rest = &t[i + 6..];
        let e = rest.split('&').next().unwrap_or("error");
        let d = t
            .find("error_description=")
            .map(|j| t[j + 18..].split('&').next().unwrap_or(""))
            .unwrap_or("")
            .replace('+', " ");
        bail!("Microsoft refused the sign-in ({e}) {d}");
    }
    let query = t.split_once('?').map(|(_, q)| q).unwrap_or(t);
    let query = query.split('#').next().unwrap_or(query);
    for kv in query.split('&') {
        if let Some(v) = kv.strip_prefix("code=") {
            if !v.is_empty() {
                return Ok(v.to_string());
            }
        }
    }
    // A bare code has no '=' or '/' in it.
    if !t.contains('=') && !t.contains('/') && t.len() > 20 {
        return Ok(t.to_string());
    }
    bail!("That does not contain a sign-in code. Copy the full address from the browser's address bar after signing in (it starts with {DESKTOP_REDIRECT}?code=).")
}

/// Exchange the authorization code for the Microsoft (access, refresh) token pair.
pub fn exchange_code(client_id: &str, code: &str) -> Result<(String, String)> {
    let (st, v) = form(
        token_url(client_id),
        &[
            ("client_id", client_id),
            ("grant_type", "authorization_code"),
            ("code", code),
            ("redirect_uri", DESKTOP_REDIRECT),
            ("scope", scope_for(client_id)),
        ],
    )?;
    if st != 200 {
        bail!(
            "Microsoft rejected the code: {}",
            v.get("error_description")
                .and_then(|x| x.as_str())
                .unwrap_or("it may have expired; sign in again")
        );
    }
    Ok((
        v["access_token"]
            .as_str()
            .context("access_token")?
            .to_string(),
        v["refresh_token"].as_str().unwrap_or_default().to_string(),
    ))
}

#[derive(Deserialize, Clone, Debug)]
pub struct DeviceCode {
    pub user_code: String,
    pub device_code: String,
    pub verification_uri: String,
    pub expires_in: u64,
    #[serde(default = "five")]
    pub interval: u64,
}
fn five() -> u64 {
    5
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Session {
    pub username: String,
    pub uuid: String,
    pub minecraft_token: String,
    pub expires_at: i64,
    /// Kept so the session can be silently refreshed. Stored only in the OS secure store (`remember`), never in a file.
    pub refresh_token: String,
}

fn form(url: &str, fields: &[(&str, &str)]) -> Result<(u16, Value)> {
    crate::netaudit::check(url)?;
    let mut resp = http::agent()
        .post(url)
        .config()
        .http_status_as_error(false)
        .build()
        .send_form(fields.iter().copied())
        .with_context(|| format!("POST {url}"))?;
    let status = resp.status().as_u16();
    let v: Value = resp.body_mut().read_json().unwrap_or(Value::Null);
    Ok((status, v))
}

fn json_post(url: &str, body: &Value) -> Result<Value> {
    crate::netaudit::check(url)?;
    let mut resp = http::agent()
        .post(url)
        .header("Accept", "application/json")
        .config()
        .http_status_as_error(false)
        .build()
        .send_json(body)
        .with_context(|| format!("POST {url}"))?;
    let status = resp.status();
    let v: Value = resp.body_mut().read_json().unwrap_or(Value::Null);
    if !status.is_success() {
        let xerr = v.get("XErr").and_then(|x| x.as_u64());
        bail!(
            "{}",
            explain_xerr(xerr).unwrap_or_else(|| format!("{url} returned HTTP {status}"))
        );
    }
    Ok(v)
}

/// Friendly text for the common XSTS error codes.
pub fn explain_xerr(code: Option<u64>) -> Option<String> {
    Some(
        match code? {
            2148916233 => "This Microsoft account has no Xbox profile yet — sign in once at xbox.com to create one.",
            2148916235 => "Xbox Live is not available in your country/region.",
            2148916236 | 2148916237 => "This account needs adult verification on the Xbox site.",
            2148916238 => "This is a child account — add it to a Microsoft Family to continue.",
            _ => return None,
        }
        .to_string(),
    )
}

/// Step 1: ask Microsoft for a user code to show the player.
pub fn begin(client_id: &str) -> Result<DeviceCode> {
    if is_legacy(client_id) {
        bail!("The built-in sign-in uses the browser flow. Use the sign-in window or paste the address, or set your own Azure application id to use a device code.");
    }
    let (st, v) = form(DEVICE, &[("client_id", client_id), ("scope", SCOPE)])?;
    if st != 200 {
        bail!(
            "Device-code request failed: {}",
            v.get("error_description")
                .and_then(|x| x.as_str())
                .unwrap_or("unknown error")
        );
    }
    serde_json::from_value(v).context("device code response")
}

/// Step 2: poll until the player approves in the browser (blocking; call from a worker thread).
/// `cancelled` lets the UI abort. Returns the Microsoft (access, refresh) token pair.
pub fn wait_for_approval(
    client_id: &str,
    dc: &DeviceCode,
    cancelled: &dyn Fn() -> bool,
) -> Result<(String, String)> {
    let deadline = Instant::now() + Duration::from_secs(dc.expires_in);
    let mut interval = dc.interval.max(1);
    while Instant::now() < deadline {
        if cancelled() {
            bail!("Sign-in cancelled");
        }
        std::thread::sleep(Duration::from_secs(interval));
        let (_, v) = form(
            TOKEN,
            &[
                ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
                ("client_id", client_id),
                ("device_code", &dc.device_code),
            ],
        )?;
        match v.get("error").and_then(|e| e.as_str()) {
            None => {
                let at = v["access_token"]
                    .as_str()
                    .context("access_token missing")?
                    .to_string();
                let rt = v["refresh_token"].as_str().unwrap_or_default().to_string();
                return Ok((at, rt));
            }
            Some("authorization_pending") => {}
            Some("slow_down") => interval += 5,
            Some("authorization_declined") => bail!("Sign-in was declined"),
            Some("expired_token") => bail!("The code expired — start again"),
            Some(other) => bail!("Sign-in failed: {other}"),
        }
    }
    bail!("The code expired — start again")
}

/// Silent refresh using a stored refresh token.
pub fn refresh_microsoft(client_id: &str, refresh_token: &str) -> Result<(String, String)> {
    let (st, v) = form(
        token_url(client_id),
        &[
            ("grant_type", "refresh_token"),
            ("client_id", client_id),
            ("refresh_token", refresh_token),
            ("scope", scope_for(client_id)),
        ],
    )?;
    if st != 200 {
        bail!("Session expired — please sign in again");
    }
    Ok((
        v["access_token"]
            .as_str()
            .context("access_token")?
            .to_string(),
        v["refresh_token"]
            .as_str()
            .unwrap_or(refresh_token)
            .to_string(),
    ))
}

/// `XBL3.0 x=<uhs>;<xsts>` — the identity token Minecraft services expects.
pub fn identity_token(uhs: &str, xsts: &str) -> String {
    format!("XBL3.0 x={uhs};{xsts}")
}

/// Keep the refresh token in the OS secure store so the next launch can sign in silently. Never written to a file.
pub fn remember(session: &Session) -> Result<()> {
    crate::secrets::put(
        &crate::secrets::refresh_key(&session.uuid),
        &session.refresh_token,
    )
}

/// Silent sign-in from the stored refresh token. Fails plainly if there is none (the player signs in again).
pub fn resume(client_id: &str, uuid: &str) -> Result<Session> {
    let rt = crate::secrets::get(&crate::secrets::refresh_key(uuid))
        .context("No saved Microsoft session. Sign in again.")?;
    let (access, refresh) = refresh_microsoft(client_id, &rt)?;
    let s = minecraft_login(&access, &refresh)?;
    remember(&s)?;
    Ok(s)
}

/// Step 3: exchange the Microsoft access token for a Minecraft session.
pub fn minecraft_login(ms_access: &str, ms_refresh: &str) -> Result<Session> {
    let prefix = rps_prefix(&client_id().unwrap_or_default());
    minecraft_login_with(prefix, ms_access, ms_refresh)
}

/// Same as [`minecraft_login`] with an explicit RPS ticket prefix (`t=` legacy, `d=` Azure).
pub fn minecraft_login_with(
    rps_prefix: &str,
    ms_access: &str,
    ms_refresh: &str,
) -> Result<Session> {
    let xbl = json_post(
        "https://user.auth.xboxlive.com/user/authenticate",
        &json!({"Properties":{"AuthMethod":"RPS","SiteName":"user.auth.xboxlive.com","RpsTicket":format!("{rps_prefix}{ms_access}")},"RelyingParty":"http://auth.xboxlive.com","TokenType":"JWT"}),
    )?;
    let xbl_token = xbl["Token"].as_str().context("XBL token")?;
    let xsts = json_post(
        "https://xsts.auth.xboxlive.com/xsts/authorize",
        &json!({"Properties":{"SandboxId":"RETAIL","UserTokens":[xbl_token]},"RelyingParty":"rp://api.minecraftservices.com/","TokenType":"JWT"}),
    )?;
    let xsts_token = xsts["Token"].as_str().context("XSTS token")?;
    let uhs = xsts
        .pointer("/DisplayClaims/xui/0/uhs")
        .and_then(|x| x.as_str())
        .context("XSTS user hash")?;
    let mc = json_post(
        "https://api.minecraftservices.com/authentication/login_with_xbox",
        &json!({"identityToken": identity_token(uhs, xsts_token)}),
    )?;
    let token = mc["access_token"]
        .as_str()
        .context("Minecraft token")?
        .to_string();
    let expires = mc["expires_in"].as_i64().unwrap_or(86_400);

    crate::netaudit::check("https://api.minecraftservices.com/minecraft/profile")?;
    let mut resp = http::agent()
        .get("https://api.minecraftservices.com/minecraft/profile")
        .header("Authorization", &format!("Bearer {token}"))
        .config()
        .http_status_as_error(false)
        .build()
        .call()?;
    if resp.status().as_u16() == 404 {
        bail!("This Microsoft account does not own Minecraft: Java Edition. You can still play with an offline account.");
    }
    let p: Value = resp.body_mut().read_json().context("profile")?;
    Ok(Session {
        username: p["name"].as_str().context("profile name")?.to_string(),
        uuid: p["id"].as_str().context("profile id")?.to_string(),
        minecraft_token: token,
        expires_at: crate::store::now_unix() + expires,
        refresh_token: ms_refresh.to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn code_is_found_in_any_pasted_form() {
        let url = "https://login.live.com/oauth20_desktop.srf?code=M.C123-abc_DEF&lc=1033";
        assert_eq!(code_from_redirect(url).unwrap(), "M.C123-abc_DEF");
        assert_eq!(code_from_redirect("?lc=1033&code=XYZ").unwrap(), "XYZ");
        assert_eq!(
            code_from_redirect("M.C507_BAY.2.U.abcdefghijklmnop").unwrap(),
            "M.C507_BAY.2.U.abcdefghijklmnop"
        );
        assert!(code_from_redirect("https://login.live.com/oauth20_desktop.srf?error=access_denied&error_description=No+way").unwrap_err().to_string().contains("access_denied"));
        assert!(code_from_redirect("hello").is_err());
    }
    #[test]
    fn authorize_url_is_encoded() {
        let u = authorize_url("abc-123");
        assert!(
            u.contains("client_id=abc-123")
                && u.contains("redirect_uri=https%3A%2F%2Flogin.live.com%2Foauth20_desktop.srf")
        );
        assert!(u.contains("scope=XboxLive.signin%20offline_access"));
    }
    #[test]
    fn identity_token_format() {
        assert_eq!(identity_token("123", "abc"), "XBL3.0 x=123;abc");
    }

    #[test]
    fn xerr_messages() {
        assert!(explain_xerr(Some(2148916233))
            .unwrap()
            .contains("Xbox profile"));
        assert!(explain_xerr(Some(1)).is_none());
        assert!(explain_xerr(None).is_none());
    }

    #[test]
    fn device_code_defaults_interval() {
        let d: DeviceCode = serde_json::from_str(r#"{"user_code":"ABCD","device_code":"x","verification_uri":"https://microsoft.com/link","expires_in":900}"#).unwrap();
        assert_eq!(d.interval, 5);
    }

    #[test]
    fn launcher_client_id_uses_the_legacy_live_flow() {
        let u = authorize_url(LAUNCHER_CLIENT_ID);
        assert!(u.starts_with("https://login.live.com/oauth20_authorize.srf?client_id=00000000402b5328&response_type=code"));
        assert!(u.contains("scope=service%3A%3Auser.auth.xboxlive.com%3A%3AMBI_SSL"));
        assert!(u.contains("redirect_uri=https%3A%2F%2Flogin.live.com%2Foauth20_desktop.srf"));
        assert!(is_legacy(LAUNCHER_CLIENT_ID) && !is_legacy("abc-123"));
        assert_eq!(rps_prefix(LAUNCHER_CLIENT_ID), "t=");
        assert_eq!(rps_prefix("abc-123"), "d=");
        assert_eq!(
            token_url(LAUNCHER_CLIENT_ID),
            "https://login.live.com/oauth20_token.srf"
        );
        assert!(begin(LAUNCHER_CLIENT_ID)
            .unwrap_err()
            .to_string()
            .contains("browser flow"));
    }
    #[test]
    fn a_client_id_is_always_available() {
        std::env::remove_var("LUMINOS_MS_CLIENT_ID");
        assert!(client_id().is_some());
    }
}
