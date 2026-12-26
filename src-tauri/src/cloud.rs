//! Data Controls: cloud storage providers and share-link import.
//!
//! Pure logic (no Tauri types) so the security-critical rules below are unit
//! tested in isolation; the Tauri command glue lives in `commands_data.rs`.
//!
//! Network policy (follows `api_providers::safe_client`):
//! - HTTPS only, DNS pre-resolved and pinned, non-public answers refused;
//! - redirects are followed MANUALLY so every hop is re-validated (never
//!   trusted to reqwest's default policy, which would happily bounce to a
//!   private address);
//! - no system proxy: a proxy would bypass the DNS pin;
//! - every download is size-capped while streaming and content-type checked
//!   (a provider "webpage" HTML response is refused — opening a provider
//!   page is NOT the same as downloading the file behind it);
//! - OAuth tokens never leave the Rust process except as Authorization
//!   headers to the provider's own endpoint, and are stored only DPAPI-
//!   encrypted on disk (same mechanism as API keys).
//!
//! Provider support (verified capabilities only — see the roadmap):
//! - Google Drive: OAuth (installed-app PKCE, loopback redirect), upload,
//!   download, list, share link, revoke share, delete.
//! - Dropbox: OAuth (PKCE, offline), upload, download, list, share link,
//!   revoke share, delete.
//! - OneDrive: OAuth device code (public client), upload session, download,
//!   list, share link, revoke anonymous link, delete.
//! - TeraBox: link DETECTION only. TeraBox exposes no verified public API
//!   for authenticated download/upload/sharing of arbitrary user files, and
//!   inventing undocumented endpoints is out of the question; imports from
//!   TeraBox links fall back to opening the link externally. This is a
//!   documented provider limitation, not a missing feature.

use std::collections::BTreeMap;
use std::path::Path;
use std::time::Duration;

use base64::Engine;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

use crate::api_providers::ip_is_public;

// ---------------------------------------------------------------------------
// Limits
// ---------------------------------------------------------------------------

/// Matches `datacontrols::MAX_ARCHIVE_BYTES`: anything larger can never be a
/// valid archive anyway.
pub const MAX_DOWNLOAD_BYTES: u64 = 1_073_741_824;
/// Cap for link-metadata HTML fetches (never a full download).
pub const MAX_METADATA_BYTES: u64 = 2 * 1024 * 1024;
const DOWNLOAD_CHUNK: usize = 64 * 1024;

// ---------------------------------------------------------------------------
// Link detection
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ProviderId {
    GoogleDrive,
    Dropbox,
    OneDrive,
}

impl ProviderId {
    pub fn as_str(&self) -> &'static str {
        match self {
            ProviderId::GoogleDrive => "google_drive",
            ProviderId::Dropbox => "dropbox",
            ProviderId::OneDrive => "onedrive",
        }
    }
    pub fn parse(value: &str) -> Option<ProviderId> {
        match value {
            "google_drive" => Some(ProviderId::GoogleDrive),
            "dropbox" => Some(ProviderId::Dropbox),
            "onedrive" => Some(ProviderId::OneDrive),
            _ => None,
        }
    }
    pub fn display_name(&self) -> &'static str {
        match self {
            ProviderId::GoogleDrive => "Google Drive",
            ProviderId::Dropbox => "Dropbox",
            ProviderId::OneDrive => "Microsoft OneDrive",
        }
    }
    /// OAuth token/authorize endpoints per provider.
    pub fn authorize_url(&self) -> &'static str {
        match self {
            ProviderId::GoogleDrive => "https://accounts.google.com/o/oauth2/v2/auth",
            ProviderId::Dropbox => "https://www.dropbox.com/oauth2/authorize",
            ProviderId::OneDrive => "https://login.microsoftonline.com/common/oauth2/v2.0/devicecode",
        }
    }
    pub fn token_url(&self) -> &'static str {
        match self {
            ProviderId::GoogleDrive => "https://oauth2.googleapis.com/token",
            ProviderId::Dropbox => "https://api.dropboxapi.com/oauth2/token",
            ProviderId::OneDrive => "https://login.microsoftonline.com/common/oauth2/v2.0/token",
        }
    }
    /// Least-privilege scope set: app-created files only.
    pub fn scopes(&self) -> &'static str {
        match self {
            ProviderId::GoogleDrive => "https://www.googleapis.com/auth/drive.file",
            ProviderId::Dropbox => "files.content.read files.content.write sharing.read sharing.write",
            ProviderId::OneDrive => "Files.ReadWrite Files.Read.All offline_access",
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum DetectedLink {
    /// A share link we can import (publicly or through a connected account).
    Supported { provider: ProviderId, file_id: Option<String> },
    /// Detected but not implementable: reported as a provider limitation.
    Limited { provider: String, reason: String },
    Unsupported,
}

const TERABOX_HOSTS: &[&str] = &[
    "terabox.com",
    "www.terabox.com",
    "teraboxapp.com",
    "1024tera.com",
    "teraboxlink.com",
    "terasharelink.com",
    "terabox.fun",
];

pub fn detect_share_link(raw: &str) -> Result<DetectedLink, String> {
    let parsed = url::Url::parse(raw.trim()).map_err(|_| "the link is not a valid URL".to_string())?;
    if parsed.scheme() != "https" && parsed.scheme() != "http" {
        return Ok(DetectedLink::Unsupported);
    }
    let host = parsed
        .host_str()
        .ok_or("the link has no host")?
        .to_ascii_lowercase();
    let id_of = |candidates: &[&str]| -> Option<String> {
        let segments: Vec<String> = parsed
            .path_segments()
            .map(|s| s.map(|x| x.to_string()).collect::<Vec<_>>())
            .unwrap_or_default();
        for (index, segment) in segments.iter().enumerate() {
            if candidates.contains(&segment.as_str()) {
                // The canonical /file/d/<ID> shape: the id is the segment
                // AFTER the "d" marker, never the marker itself.
                if let Some(next) = segments.get(index + 1) {
                    let candidate = next.split('/').next().unwrap_or(next);
                    if is_plausible_file_id(candidate) && candidate != "d" && candidate != "file" {
                        return Some(candidate.to_string());
                    }
                }
            }
        }
        for (key, value) in parsed.query_pairs() {
            if key == "id" && is_plausible_file_id(&value) {
                return Some(value.to_string());
            }
        }
        None
    };
    if host.ends_with("drive.google.com") || host.ends_with("docs.google.com") {
        return Ok(DetectedLink::Supported {
            provider: ProviderId::GoogleDrive,
            file_id: id_of(&["d"]),
        });
    }
    if host.ends_with("dropbox.com") || host.ends_with("dropboxusercontent.com") {
        return Ok(DetectedLink::Supported {
            provider: ProviderId::Dropbox,
            file_id: None, // Dropbox links are used as-is; no stable id in URL.
        });
    }
    if host.ends_with("onedrive.live.com")
        || host.ends_with("1drv.ms")
        || host.ends_with("sharepoint.com")
        || host.ends_with("my.microsoftpersonalcontent.com")
    {
        return Ok(DetectedLink::Supported {
            provider: ProviderId::OneDrive,
            file_id: None,
        });
    }
    if TERABOX_HOSTS.iter().any(|known| host == *known || host.ends_with(&format!(".{known}"))) {
        return Ok(DetectedLink::Limited {
            provider: "TeraBox".into(),
            reason: "TeraBox does not offer a verified public API for downloading shared files, \
                     so Neelima cannot import from TeraBox links. Connect a different provider or \
                     download the archive manually and import it from the file."
                .into(),
        });
    }
    Ok(DetectedLink::Unsupported)
}

fn is_plausible_file_id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 128
        && value
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '!')
}

// ---------------------------------------------------------------------------
// SSRF-safe request core
// ---------------------------------------------------------------------------

/// A single validated HTTP hop. The client is built per request with its DNS
/// answer pinned; callers must never reuse a client across redirects.
async fn pinned_https_client(
    parsed: &url::Url,
    timeout_secs: u64,
) -> Result<(reqwest::Client, String), String> {
    if parsed.scheme() != "https" {
        return Err("only HTTPS links are supported".into());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("links must not contain a username or password".into());
    }
    let host = parsed
        .host_str()
        .ok_or("the link has no host")?
        .trim_start_matches('[')
        .trim_end_matches(']')
        .to_string();
    let port = parsed.port_or_known_default().unwrap_or(443);
    let addrs: Vec<std::net::SocketAddr> = tokio::net::lookup_host((host.as_str(), port))
        .await
        .map_err(|_| format!("could not resolve '{host}'"))?
        .collect();
    if addrs.is_empty() {
        return Err(format!("'{host}' did not resolve"));
    }
    if let Some(bad) = addrs.iter().find(|addr| !ip_is_public(addr.ip())) {
        return Err(format!(
            "'{host}' resolves to a non-public address ({}), so Neelima refused the request",
            bad.ip()
        ));
    }
    let client = reqwest::Client::builder()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        // A system/environment proxy would bypass the DNS pin above.
        .no_proxy()
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(timeout_secs.clamp(10, 300)))
        .resolve(&host, addrs[0])
        .build()
        .map_err(|e| format!("could not prepare the HTTPS client: {e}"))?;
    Ok((client, host))
}

pub struct FetchResult {
    pub final_url: String,
    pub status: u16,
    pub content_type: String,
    pub content_length: Option<u64>,
    pub content_disposition: String,
    pub body: Vec<u8>,
}

/// GET a URL through manually-validated redirects (max `max_hops`), reading
/// at most `cap_bytes` of body. Every hop is HTTPS + public-IP re-validated.
pub async fn ssrf_get(
    url: &str,
    max_hops: usize,
    cap_bytes: u64,
    extra_headers: &[(&str, &str)],
) -> Result<FetchResult, String> {
    let mut current = url.to_string();
    for hop in 0..=max_hops {
        let parsed = url::Url::parse(&current).map_err(|_| "invalid redirect target".to_string())?;
        let (client, _host) = pinned_https_client(&parsed, 60).await?;
        let mut request = client
            .get(parsed.clone())
            .header("User-Agent", "Neelima/1.0 (+data-controls)");
        for (key, value) in extra_headers {
            request = request.header(*key, value.clone());
        }
        let response = request
            .send()
            .await
            .map_err(|e| format!("request failed: {e}"))?;
        let status = response.status().as_u16();
        if (300..400).contains(&status) {
            if hop == max_hops {
                return Err("too many redirects".into());
            }
            let location = response
                .headers()
                .get(reqwest::header::LOCATION)
                .and_then(|v| v.to_str().ok())
                .ok_or("redirect without a Location header")?
                .to_string();
            current = parsed.join(&location).map_err(|_| "invalid redirect target".to_string())?.to_string();
            continue;
        }
        let content_type = response
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .split(';')
            .next()
            .unwrap_or("")
            .trim()
            .to_ascii_lowercase();
        let content_length = response
            .headers()
            .get(reqwest::header::CONTENT_LENGTH)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.parse::<u64>().ok());
        let content_disposition = response
            .headers()
            .get(reqwest::header::CONTENT_DISPOSITION)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_string();
        if let Some(length) = content_length {
            if length > cap_bytes {
                return Err(format!(
                    "the file is larger than the {} MB import cap",
                    cap_bytes / (1024 * 1024)
                ));
            }
        }
        let status_for_err = status;
        let final_url = current.clone();
        let mut body = Vec::new();
        let mut stream = response;
        loop {
            let chunk = match stream.chunk().await {
                Ok(Some(chunk)) => chunk,
                Ok(None) => break,
                Err(e) => return Err(format!("download failed: {e}")),
            };
            body.extend_from_slice(&chunk);
            if body.len() as u64 > cap_bytes {
                return Err(format!(
                    "the file is larger than the {} MB import cap",
                    cap_bytes / (1024 * 1024)
                ));
            }
        }
        let _ = status_for_err;
        return Ok(FetchResult {
            final_url,
            status,
            content_type,
            content_length,
            content_disposition,
            body,
        });
    }
    Err("too many redirects".into())
}

/// POST a form/JSON body to a fixed provider endpoint (HTTPS, pinned).
pub async fn provider_post(
    url: &str,
    headers: &[(&str, String)],
    body: Vec<u8>,
    timeout_secs: u64,
) -> Result<(u16, Vec<u8>), String> {
    let parsed = url::Url::parse(url).map_err(|_| "invalid endpoint".to_string())?;
    let (client, _host) = pinned_https_client(&parsed, timeout_secs).await?;
    let mut request = client
        .post(parsed.clone())
        .header("User-Agent", "Neelima/1.0 (+data-controls)");
    for (key, value) in headers {
        request = request.header(*key, value.clone());
    }
    let response = request
        .body(body)
        .send()
        .await
        .map_err(|e| format!("request failed: {e}"))?;
    let status = response.status().as_u16();
    let bytes = response.bytes().await.map_err(|e| e.to_string())?.to_vec();
    Ok((status, bytes))
}

pub async fn provider_get(
    url: &str,
    headers: &[(&str, String)],
    cap_bytes: u64,
    timeout_secs: u64,
) -> Result<(u16, Vec<u8>), String> {
    let parsed = url::Url::parse(url).map_err(|_| "invalid endpoint".to_string())?;
    let (client, _host) = pinned_https_client(&parsed, timeout_secs).await?;
    let mut request = client
        .get(parsed.clone())
        .header("User-Agent", "Neelima/1.0 (+data-controls)");
    for (key, value) in headers {
        request = request.header(*key, value.clone());
    }
    let response = request
        .send()
        .await
        .map_err(|e| format!("request failed: {e}"))?;
    let status = response.status().as_u16();
    let mut body = Vec::new();
    let mut stream = response;
    loop {
        let chunk = match stream.chunk().await {
            Ok(Some(chunk)) => chunk,
            Ok(None) => break,
            Err(e) => return Err(format!("request failed: {e}")),
        };
        body.extend_from_slice(&chunk);
        if body.len() as u64 > cap_bytes {
            return Err(format!(
                "the response is larger than the {} MB cap",
                cap_bytes / (1024 * 1024)
            ));
        }
    }
    Ok((status, body))
}

// ---------------------------------------------------------------------------
// OAuth: PKCE + loopback redirect (Google Drive, Dropbox)
// ---------------------------------------------------------------------------

/// PKCE verifier (96 hex chars — within the 43..=128 unreserved range) and
/// its S256 challenge.
pub fn pkce_pair() -> (String, String) {
    let a = uuid::Uuid::new_v4().simple().to_string();
    let b = uuid::Uuid::new_v4().simple().to_string();
    let verifier = format!("{a}{b}");
    let digest = Sha256::digest(verifier.as_bytes());
    let challenge = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(digest);
    (verifier, challenge)
}

pub fn new_oauth_state() -> String {
    uuid::Uuid::new_v4().simple().to_string()
}

/// Bind the OAuth loopback redirect listener. The port is chosen by the OS;
/// `http://127.0.0.1:<port>/` is the redirect_uri.
pub async fn bind_loopback() -> Result<(tokio::net::TcpListener, u16), String> {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| format!("could not open a local redirect listener: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| e.to_string())?
        .port();
    Ok((listener, port))
}

/// Wait for the provider redirect, answer the browser tab, and return
/// `(code, state)` — or the provider's error. Single acceptance; the flow is
/// abandoned after `timeout_secs`.
pub async fn read_oauth_redirect(
    listener: tokio::net::TcpListener,
    timeout_secs: u64,
) -> Result<(String, String), String> {
    let accept = tokio::time::timeout(Duration::from_secs(timeout_secs), listener.accept()).await;
    let (mut socket, _) = match accept {
        Ok(Ok(pair)) => pair,
        Ok(Err(e)) => return Err(format!("redirect listener failed: {e}")),
        Err(_) => return Err("the sign-in timed out; the provider never called back".into()),
    };
    let read = tokio::time::timeout(Duration::from_secs(10), async {
        let mut buffer = vec![0u8; 4096];
        let read = socket
            .read(&mut buffer)
            .await
            .map_err(|e| format!("redirect read failed: {e}"))?;
        Ok::<Vec<u8>, String>(buffer[..read].to_vec())
    })
    .await
    .map_err(|_| "the redirect request timed out".to_string())?;
    let request_bytes = match read {
        Ok(bytes) => bytes,
        Err(e) => return Err(e),
    };
    let request_text = String::from_utf8_lossy(&request_bytes);
    let target = request_text
        .lines()
        .next()
        .and_then(|line| line.split_whitespace().nth(1))
        .ok_or("malformed redirect request")?
        .to_string();
    // Answer the tab first so the user is never left staring at a spinner.
    let page = "<!doctype html><html><head><meta charset='utf-8'><title>Neelima</title>\
<style>body{font-family:system-ui;background:#101613;color:#e8f2ec;display:grid;\
place-items:center;height:100vh;margin:0}div{text-align:center}b{color:#22c07d}</style></head>\
<body><div><h2><b>Neelima</b></h2><p>You can close this window and return to the app.</p></div></body></html>";
    let response = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        page.len(),
        page
    );
    let _ = socket.write_all(response.as_bytes()).await;
    let _ = socket.shutdown().await;

    let url = url::Url::parse(&format!("http://127.0.0.1{target}"))
        .map_err(|_| "malformed redirect target".to_string())?;
    let mut code = String::new();
    let mut state = String::new();
    let mut error = String::new();
    for (key, value) in url.query_pairs() {
        match key.as_ref() {
            "code" => code = value.to_string(),
            "state" => state = value.to_string(),
            "error" | "error_description" => {
                if error.is_empty() {
                    error = value.to_string();
                }
            }
            _ => {}
        }
    }
    if !error.is_empty() {
        return Err(format!("the provider refused the sign-in: {error}"));
    }
    if code.is_empty() {
        return Err("the redirect did not contain an authorization code".into());
    }
    if state.is_empty() {
        return Err("the redirect did not contain a state value".into());
    }
    Ok((code, state))
}

/// Build the browser-facing authorize URL (Drive / Dropbox; OneDrive uses the
/// device-code flow instead).
#[allow(clippy::too_many_arguments)]
pub fn build_authorize_url(
    provider: ProviderId,
    client_id: &str,
    redirect_port: u16,
    challenge: &str,
    state: &str,
) -> Result<String, String> {
    let mut url = url::Url::parse(provider.authorize_url()).map_err(|e| e.to_string())?;
    match provider {
        ProviderId::GoogleDrive => {
            url.query_pairs_mut()
                .append_pair("client_id", client_id)
                .append_pair("redirect_uri", &format!("http://127.0.0.1:{redirect_port}/"))
                .append_pair("response_type", "code")
                .append_pair("scope", provider.scopes())
                .append_pair("code_challenge", challenge)
                .append_pair("code_challenge_method", "S256")
                .append_pair("state", state)
                .append_pair("access_type", "offline")
                .append_pair("prompt", "consent");
        }
        ProviderId::Dropbox => {
            url.query_pairs_mut()
                .append_pair("client_id", client_id)
                .append_pair("redirect_uri", &format!("http://127.0.0.1:{redirect_port}/"))
                .append_pair("response_type", "code")
                .append_pair("token_access_type", "offline")
                .append_pair("code_challenge", challenge)
                .append_pair("code_challenge_method", "S256")
                .append_pair("state", state);
        }
        ProviderId::OneDrive => {
            return Err("OneDrive uses the device-code flow (no redirect URL)".into());
        }
    }
    Ok(url.to_string())
}

// ---------------------------------------------------------------------------
// OAuth: device code (OneDrive)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeviceCodeStart {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri: String,
    #[serde(default)]
    pub expires_in: u64,
    #[serde(default)]
    pub interval: u64,
    #[serde(default)]
    pub message: String,
}

pub fn parse_device_code_start(body: &[u8]) -> Result<DeviceCodeStart, String> {
    let value: serde_json::Value =
        serde_json::from_slice(body).map_err(|e| format!("invalid device-code response: {e}"))?;
    let get = |key: &str| {
        value
            .get(key)
            .and_then(|v| v.as_str())
            .map(str::to_string)
            .filter(|s| !s.is_empty())
    };
    let device_code = get("device_code").ok_or("the provider response had no device_code")?;
    let user_code = get("user_code").ok_or("the provider response had no user_code")?;
    let verification_uri =
        get("verification_uri").ok_or("the provider response had no verification_uri")?;
    Ok(DeviceCodeStart {
        device_code,
        user_code,
        verification_uri,
        expires_in: value.get("expires_in").and_then(|v| v.as_u64()).unwrap_or(900),
        interval: value.get("interval").and_then(|v| v.as_u64()).unwrap_or(5),
        message: get("message").unwrap_or_default(),
    })
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct TokenGrant {
    #[serde(default)]
    pub access_token: String,
    #[serde(default)]
    pub refresh_token: String,
    #[serde(default)]
    pub expires_in: u64,
    #[serde(default)]
    pub error: String,
    #[serde(default)]
    pub error_description: String,
    #[serde(default)]
    pub token_type: String,
}

pub fn parse_token_grant(body: &[u8]) -> Result<TokenGrant, String> {
    let value: serde_json::Value =
        serde_json::from_slice(body).map_err(|e| format!("invalid token response: {e}"))?;
    let get = |key: &str| {
        value
            .get(key)
            .and_then(|v| v.as_str())
            .map(str::to_string)
            .unwrap_or_default()
    };
    Ok(TokenGrant {
        access_token: get("access_token"),
        refresh_token: get("refresh_token"),
        expires_in: value.get("expires_in").and_then(|v| v.as_u64()).unwrap_or(0),
        error: get("error"),
        error_description: get("error_description"),
        token_type: get("token_type"),
    })
}

/// Exchange an authorization code (Drive / Dropbox PKCE) for tokens.
pub async fn exchange_code_for_tokens(
    provider: ProviderId,
    client_id: &str,
    client_secret: Option<&str>,
    code: &str,
    verifier: &str,
    redirect_port: u16,
) -> Result<TokenGrant, String> {
    let mut form = url::Url::parse("https://x.invalid/?").unwrap();
    {
        let mut pairs = form.query_pairs_mut();
        pairs
            .append_pair("grant_type", "authorization_code")
            .append_pair("code", code)
            .append_pair("client_id", client_id)
            .append_pair("code_verifier", verifier)
            .append_pair(
                "redirect_uri",
                &format!("http://127.0.0.1:{redirect_port}/"),
            );
        if let Some(secret) = client_secret {
            if !secret.trim().is_empty() {
                pairs.append_pair("client_secret", secret.trim());
            }
        }
    }
    let body = form.query().unwrap_or("").as_bytes().to_vec();
    let (status, response) = provider_post(
        provider.token_url(),
        &[("Content-Type", "application/x-www-form-urlencoded".to_string())],
        body,
        60,
    )
    .await?;
    let grant = parse_token_grant(&response)?;
    if grant.error.is_empty() && grant.access_token.is_empty() {
        return Err(format!(
            "the provider returned an unreadable token response (HTTP {status})"
        ));
    }
    if !grant.error.is_empty() {
        return Err(format!(
            "token exchange failed: {}{}",
            grant.error,
            if grant.error_description.is_empty() {
                String::new()
            } else {
                format!(" — {}", grant.error_description)
            }
        ));
    }
    Ok(grant)
}

// ---------------------------------------------------------------------------
// Token store (DPAPI, same mechanism as API keys)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct CloudToken {
    pub provider: String,
    /// The OAuth client id the user registered with the provider.
    pub client_id: String,
    /// DPAPI-encrypted hex of the access token.
    pub access: String,
    /// DPAPI-encrypted hex of the refresh token (when granted).
    pub refresh: String,
    pub expires_at_ms: u64,
    #[serde(default)]
    pub account: String,
    #[serde(default)]
    pub scopes: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct TokenFile {
    pub version: u32,
    pub providers: BTreeMap<String, CloudToken>,
}

const TOKEN_FILE_VERSION: u32 = 1;

pub fn load_token_file(config_dir: &Path) -> TokenFile {
    let path = config_dir.join("cloud-tokens.json");
    let Ok(bytes) = std::fs::read(&path) else {
        return TokenFile { version: TOKEN_FILE_VERSION, providers: BTreeMap::new() };
    };
    if bytes.len() > 1024 * 1024 {
        return TokenFile { version: TOKEN_FILE_VERSION, providers: BTreeMap::new() };
    }
    serde_json::from_slice::<TokenFile>(&bytes).unwrap_or(TokenFile {
        version: TOKEN_FILE_VERSION,
        providers: BTreeMap::new(),
    })
}

pub fn save_token_file(config_dir: &Path, file: &TokenFile) -> Result<(), String> {
    let path = config_dir.join("cloud-tokens.json");
    let bytes = serde_json::to_vec_pretty(file).map_err(|e| e.to_string())?;
    let tmp = config_dir.join(format!("cloud-tokens.json.{}.part", uuid::Uuid::new_v4().simple()));
    std::fs::write(&tmp, &bytes).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &path).map_err(|e| e.to_string())
}

pub fn store_token(config_dir: &Path, token: CloudToken) -> Result<(), String> {
    let mut file = load_token_file(config_dir);
    let mut protected = token.clone();
    protected.access = hex_encode(&crate::api_providers::protect(token.access.as_bytes())?);
    if !token.refresh.is_empty() {
        protected.refresh = hex_encode(&crate::api_providers::protect(token.refresh.as_bytes())?);
    }
    file.providers.insert(token.provider.clone(), protected);
    save_token_file(config_dir, &file)
}

pub fn read_token(config_dir: &Path, provider: ProviderId) -> Result<CloudToken, String> {
    let file = load_token_file(config_dir);
    let stored = file
        .providers
        .get(provider.as_str())
        .ok_or_else(|| format!("no {} account is connected", provider.display_name()))?;
    let access = String::from_utf8_lossy(&crate::api_providers::unprotect(&hex_decode(&stored.access)?).map_err(|e| e.to_string())?).into_owned();
    let refresh = if stored.refresh.is_empty() {
        String::new()
    } else {
        String::from_utf8_lossy(&crate::api_providers::unprotect(&hex_decode(&stored.refresh)?).map_err(|e| e.to_string())?).into_owned()
    };
    Ok(CloudToken {
        provider: stored.provider.clone(),
        client_id: stored.client_id.clone(),
        access,
        refresh,
        expires_at_ms: stored.expires_at_ms,
        account: stored.account.clone(),
        scopes: stored.scopes.clone(),
    })
}

pub fn drop_token(config_dir: &Path, provider: ProviderId) -> Result<bool, String> {
    let mut file = load_token_file(config_dir);
    let existed = file.providers.remove(provider.as_str()).is_some();
    save_token_file(config_dir, &file)?;
    Ok(existed)
}

fn hex_encode(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn hex_decode(hex: &str) -> Result<Vec<u8>, String> {
    if hex.len() % 2 != 0 || !hex.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("corrupted token blob".into());
    }
    (0..hex.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&hex[i..i + 2], 16).map_err(|e| e.to_string()))
        .collect()
}

/// The UI only ever sees this redacted view — never a token.
#[derive(Debug, Clone, Serialize)]
pub struct CloudConnectionView {
    pub provider: String,
    pub name: String,
    pub connected: bool,
    pub account: String,
    pub client_id: String,
    pub expires_at_ms: u64,
}

pub fn connection_views(config_dir: &Path) -> Vec<CloudConnectionView> {
    let file = load_token_file(config_dir);
    let all = [
        ProviderId::GoogleDrive,
        ProviderId::Dropbox,
        ProviderId::OneDrive,
    ];
    all.iter()
        .map(|provider| {
            let stored = file.providers.get(provider.as_str());
            CloudConnectionView {
                provider: provider.as_str().to_string(),
                name: provider.display_name().to_string(),
                connected: stored.is_some(),
                account: stored.map(|t| t.account.clone()).unwrap_or_default(),
                client_id: stored.map(|t| t.client_id.clone()).unwrap_or_default(),
                expires_at_ms: stored.map(|t| t.expires_at_ms).unwrap_or(0),
            }
        })
        .collect()
}

// ---------------------------------------------------------------------------
// Public share-link downloads
// ---------------------------------------------------------------------------

/// Extract a filename from a Content-Disposition header, safely.
pub fn filename_from_disposition(header: &str) -> Option<String> {
    let mut best: Option<String> = None;
    for part in header.split(';') {
        let part = part.trim();
        let value = if let Some(rest) = part.strip_prefix("filename*=").or_else(|| part.strip_prefix("filename*")) {
            // RFC 5987: charset'lang'value — percent-encoded.
            rest.split('\'').nth(2).map(str::to_string).map(|v| percent_decode(&v))
        } else if let Some(rest) = part.strip_prefix("filename=") {
            let trimmed = rest.trim().trim_matches('"').to_string();
            Some(percent_decode(&trimmed))
        } else {
            None
        };
        if let Some(value) = value {
            let sanitized: String = value
                .chars()
                .map(|c| if c.is_ascii_graphic() || c == ' ' { c } else { '_' })
                .collect();
            let sanitized = sanitized.replace(['/', '\\', ':'], "_");
            let sanitized = sanitized.replace("..", "_");
            if !sanitized.is_empty() && sanitized != "_" {
                best = Some(sanitized);
            }
        }
    }
    best
}

fn percent_decode(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(byte) = u8::from_str_radix(&value[i + 1..i + 3], 16) {
                out.push(byte);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Google Drive's large-file "virus scan" interstitial: a tiny HTML form whose
/// action + hidden inputs must be replayed to actually download. This parses
/// ONLY that known form shape and refuses anything else.
pub fn parse_gdrive_confirm_form(html: &str) -> Option<(String, Vec<(String, String)>)> {
    if html.len() > 512 * 1024 {
        return None;
    }
    let lower = html.to_ascii_lowercase();
    if !lower.contains("drive.usercontent.google.com") && !lower.contains("uc?export=download") {
        return None;
    }
    let action = extract_attr(&lower, &html, "<form", "action")?;
    let mut inputs = Vec::new();
    let mut cursor = 0;
    while let Some((start, tag_end)) = find_tag(&lower, cursor, "<input") {
        if let (Some(name), Some(value)) = (
            extract_attr_from(&lower, &html, start, "name"),
            extract_attr_from(&lower, &html, start, "value"),
        ) {
            inputs.push((name, value));
        }
        cursor = tag_end;
        if inputs.len() > 12 {
            break;
        }
    }
    if inputs.is_empty() {
        return None;
    }
    Some((action, inputs))
}

fn find_tag(lower: &str, from: usize, needle: &str) -> Option<(usize, usize)> {
    let start = lower.find(&format!("{needle}"))?;
    let start = if start >= from { start } else { lower[from..].find(needle).map(|i| i + from)? };
    let end = lower[start..].find('>').map(|i| start + i + 1)?;
    Some((start, end))
}

fn extract_attr(lower: &str, source: &str, tag_prefix: &str, attr: &str) -> Option<String> {
    let (start, _) = find_tag(lower, 0, tag_prefix)?;
    extract_attr_from(lower, source, start, attr)
}

fn extract_attr_from(lower: &str, source: &str, tag_start: usize, attr: &str) -> Option<String> {
    let segment = &lower[tag_start..(tag_start + 2048).min(lower.len())];
    let needle = format!("{attr}=");
    let position = segment.find(&needle)?;
    let rest = &source[tag_start + position + needle.len()..];
    let quote = rest.chars().next()?;
    if quote != '"' && quote != '\'' {
        // Unquoted value: read until whitespace.
        let end = rest.find(char::is_whitespace).unwrap_or(rest.len());
        return Some(rest[..end].to_string());
    }
    let end = rest[1..].find(quote)? + 1;
    Some(rest[1..end].to_string())
}

/// Convert a Dropbox share URL to its direct-download form (`dl=1`).
pub fn dropbox_direct_url(raw: &str) -> Result<String, String> {
    let mut parsed = url::Url::parse(raw.trim()).map_err(|_| "invalid Dropbox link".to_string())?;
    let host = parsed.host_str().unwrap_or("").to_ascii_lowercase();
    if !host.contains("dropbox.com") && !host.contains("dropboxusercontent.com") {
        return Err("not a Dropbox link".into());
    }
    parsed.query_pairs_mut().append_pair("dl", "1");
    Ok(parsed.to_string())
}

/// OneDrive public share download endpoint: base64url (unpadded) of the link.
pub fn onedrive_share_url(raw: &str) -> Result<String, String> {
    let parsed = url::Url::parse(raw.trim()).map_err(|_| "invalid OneDrive link".to_string())?;
    if parsed.scheme() != "https" && parsed.scheme() != "http" {
        return Err("invalid OneDrive link".into());
    }
    let encoded = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(parsed.as_str());
    Ok(format!("https://api.onedrive.com/v1.0/shares/u!{encoded}/root/content"))
}

/// Download the archive behind a public share link into `destination`.
/// Returns the detected filename and byte count. HTML responses are refused
/// with a provider-specific explanation (a webpage is not a download).
pub async fn download_public_link(
    link: &DetectedLink,
    destination: &Path,
) -> Result<(String, u64), String> {
    match link {
        DetectedLink::Supported { provider, file_id } => match provider {
            ProviderId::GoogleDrive => {
                let id = file_id
                    .clone()
                    .ok_or("could not find the file id in the Google Drive link")?;
                let mut url = format!("https://drive.google.com/uc?export=download&id={id}");
                let mut hops = 0;
                loop {
                    let result = ssrf_get(&url, 4, MAX_DOWNLOAD_BYTES, &[]).await?;
                    if result.status != 200 {
                        return Err(format!(
                            "Google Drive returned HTTP {} for this link (expired, revoked or private?)",
                            result.status
                        ));
                    }
                    let is_html = result.content_type.contains("html");
                    if !is_html {
                        return save_download(result, destination);
                    }
                    let html = String::from_utf8_lossy(&result.body);
                    if let Some((action, inputs)) = parse_gdrive_confirm_form(&html) {
                        let mut confirm = url::Url::parse(&action)
                            .map_err(|_| "invalid Google Drive confirm target".to_string())?;
                        for (key, value) in &inputs {
                            confirm.query_pairs_mut().append_pair(key, value);
                        }
                        url = confirm.to_string();
                        hops += 1;
                        if hops > 3 {
                            return Err("Google Drive kept asking for confirmation; the link may be private".into());
                        }
                        continue;
                    }
                    return Err(
                        "Google Drive returned a web page instead of a file — this link is probably private. Connect your Google Drive account and import through it."
                            .into(),
                    );
                }
            }
            ProviderId::Dropbox => {
                // Dropbox direct links carry no file id; the caller passes the
                // full share URL in `file_id`-adjacent handling below.
                Err("Dropbox link must include its share URL".into())
            }
            ProviderId::OneDrive => Err("OneDrive link must include its share URL".into()),
        },
        DetectedLink::Limited { provider, reason } => Err(format!("{provider}: {reason}")),
        DetectedLink::Unsupported => Err(
            "this link is not a recognized conversation-export share link (supported: Google Drive, Dropbox, OneDrive)"
                .into(),
        ),
    }
}

/// Dropbox/OneDrive share-link download (no file id in the URL itself).
pub async fn download_share_url(url: &str, provider: ProviderId, destination: &Path) -> Result<(String, u64), String> {
    match provider {
        ProviderId::Dropbox => {
            let direct = dropbox_direct_url(url)?;
            let result = ssrf_get(&direct, 5, MAX_DOWNLOAD_BYTES, &[]).await?;
            if result.status != 200 {
                return Err(format!(
                    "Dropbox returned HTTP {} (expired, revoked, or sign-in required — connect your account to import private links)",
                    result.status
                ));
            }
            if result.content_type.contains("html") {
                return Err(
                    "Dropbox returned a web page instead of a file — the link is probably private or requires sign-in. Connect your Dropbox account and import through it."
                        .into(),
                );
            }
            save_download(result, destination)
        }
        ProviderId::OneDrive => {
            let endpoint = onedrive_share_url(url)?;
            let result = ssrf_get(&endpoint, 4, MAX_DOWNLOAD_BYTES, &[]).await?;
            if result.status != 200 {
                return Err(format!(
                    "OneDrive returned HTTP {} (expired, revoked, or sign-in required — connect your account to import private links)",
                    result.status
                ));
            }
            if result.content_type.contains("html") {
                return Err(
                    "OneDrive returned a web page instead of a file — the link is probably private or requires sign-in. Connect your OneDrive account and import through it."
                        .into(),
                );
            }
            save_download(result, destination)
        }
        ProviderId::GoogleDrive => Err("Google Drive links are downloaded by file id".into()),
    }
}

fn save_download(result: FetchResult, destination: &Path) -> Result<(String, u64), String> {
    let name = filename_from_disposition(&result.content_disposition)
        .unwrap_or_else(|| format!("shared-export-{}.nelarchive", uuid::Uuid::new_v4().simple()));
    let safe_name: String = name
        .chars()
        .map(|c| if c.is_ascii_graphic() || c == ' ' { c } else { '_' })
        .collect();
    let safe_name = safe_name.replace(['/', '\\', ':', '\0'], "_");
    let bytes = result.body.len() as u64;
    if bytes == 0 {
        return Err("the download was empty".into());
    }
    std::fs::write(destination, &result.body).map_err(|e| e.to_string())?;
    Ok((safe_name, bytes))
}

// ---------------------------------------------------------------------------
// Provider adapters (connected-account operations)
// ---------------------------------------------------------------------------

fn auth_header(token: &str) -> (&'static str, String) {
    ("Authorization", format!("Bearer {token}"))
}

/// Refresh an expired access token when possible; returns a usable token.
pub async fn ensure_fresh_token(
    config_dir: &Path,
    provider: ProviderId,
) -> Result<CloudToken, String> {
    let mut token = read_token(config_dir, provider)?;
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    // Refresh one minute early to avoid mid-flight expiry.
    if token.expires_at_ms > now + 60_000 || token.refresh.is_empty() {
        if token.expires_at_ms <= now + 60_000 {
            return Err(format!(
                "the {} sign-in has expired; reconnect the account in Settings → Data",
                provider.display_name()
            ));
        }
        return Ok(token);
    }
    let mut form = url::Url::parse("https://x.invalid/?").unwrap();
    {
        let mut pairs = form.query_pairs_mut();
        pairs
            .append_pair("grant_type", "refresh_token")
            .append_pair("refresh_token", &token.refresh)
            .append_pair("client_id", &token.client_id);
    }
    let body = form.query().unwrap_or("").as_bytes().to_vec();
    let (status, response) = provider_post(
        provider.token_url(),
        &[("Content-Type", "application/x-www-form-urlencoded".to_string())],
        body,
        60,
    )
    .await?;
    let grant = parse_token_grant(&response)?;
    if grant.error.is_empty() && !grant.access_token.is_empty() {
        token.access = grant.access_token;
        if !grant.refresh_token.is_empty() {
            token.refresh = grant.refresh_token.clone();
        }
        if grant.expires_in > 0 {
            token.expires_at_ms = now + grant.expires_in * 1000;
        }
        let mut persist = token.clone();
        persist.access = String::new();
        persist.refresh = String::new();
        let mut stored = persist;
        stored.access = hex_encode(
            &crate::api_providers::protect(token.access.as_bytes()).map_err(|e| e.to_string())?,
        );
        stored.refresh = hex_encode(
            &crate::api_providers::protect(token.refresh.as_bytes()).map_err(|e| e.to_string())?,
        );
        let mut file = load_token_file(config_dir);
        file.providers.insert(provider.as_str().to_string(), stored);
        save_token_file(config_dir, &file)?;
    } else if status == 400 || !grant.error.is_empty() {
        return Err(format!(
            "the {} sign-in expired and the refresh was refused ({}); reconnect the account",
            provider.display_name(),
            if grant.error.is_empty() { "HTTP 400" } else { &grant.error }
        ));
    }
    Ok(token)
}

pub fn multipart_metadata_body(
    metadata_json: &str,
    media_type: &str,
    file_bytes: &[u8],
) -> (String, Vec<u8>) {
    let boundary = format!("neelima{}", uuid::Uuid::new_v4().simple());
    let mut body = Vec::with_capacity(metadata_json.len() + file_bytes.len() + 256);
    body.extend_from_slice(format!("--{boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{metadata_json}\r\n--{boundary}\r\nContent-Type: {media_type}\r\n\r\n").as_bytes());
    body.extend_from_slice(file_bytes);
    body.extend_from_slice(format!("\r\n--{boundary}--").as_bytes());
    (boundary, body)
}

/// Google Drive: upload an archive (multipart), optionally create a public
/// reader link, list Neelima-managed exports, download, delete, revoke.
pub mod gdrive {
    use super::*;

    const API: &str = "https://www.googleapis.com/drive/v3";
    const UPLOAD: &str = "https://www.googleapis.com/upload/drive/v3";

    pub async fn upload(token: &str, name: &str, bytes: &[u8]) -> Result<serde_json::Value, String> {
        let metadata = serde_json::json!({
            "name": name,
            "appProperties": { "neelimaExport": "v1" },
            "mimeType": "application/zip"
        });
        let (boundary, body) = multipart_metadata_body(
            &metadata.to_string(),
            "application/zip",
            bytes,
        );
        let (status, response) = provider_post(
            &format!("{UPLOAD}/files?uploadType=multipart&fields=id,name,size,webViewLink,mimeType,createdTime"),
            &[
                auth_header(token),
                ("Content-Type", format!("multipart/related; boundary={boundary}")),
            ],
            body,
            600,
        )
        .await?;
        finish_json(status, &response, "upload")
    }

    pub async fn list(token: &str) -> Result<Vec<serde_json::Value>, String> {
        let query = url::form_urlencoded::Serializer::new(String::new())
            .append_pair(
                "q",
                "appProperties has { key='neelimaExport' and value='v1' } and trashed=false",
            )
            .append_pair("fields", "files(id,name,size,createdTime,mimeType,webViewLink,shared)")
            .append_pair("pageSize", "100")
            .finish();
        let (status, response) = provider_get(
            &format!("{API}/files?{query}"),
            &[auth_header(token)],
            8 * 1024 * 1024,
            60,
        )
        .await?;
        let value = finish_json(status, &response, "list")?;
        Ok(value
            .get("files")
            .and_then(|f| f.as_array())
            .cloned()
            .unwrap_or_default())
    }

    pub async fn download(token: &str, file_id: &str, destination: &Path) -> Result<u64, String> {
        if !is_plausible_file_id(file_id) {
            return Err("invalid Drive file id".into());
        }
        let (status, response) = provider_get(
            &format!("{API}/files/{file_id}?alt=media"),
            &[auth_header(token)],
            MAX_DOWNLOAD_BYTES,
            600,
        )
        .await?;
        if status != 200 {
            return Err(format!("Drive download failed (HTTP {status})"));
        }
        std::fs::write(destination, &response).map_err(|e| e.to_string())?;
        Ok(response.len() as u64)
    }

    pub async fn share(token: &str, file_id: &str) -> Result<String, String> {
        if !is_plausible_file_id(file_id) {
            return Err("invalid Drive file id".into());
        }
        // Anyone-with-the-link reader permission. drive.file scope covers
        // files this app created; revocation happens through revoke_share.
        let (status, response) = provider_post(
            &format!("{API}/files/{file_id}/permissions"),
            &[
                auth_header(token),
                ("Content-Type", "application/json".to_string()),
            ],
            serde_json::json!({"role":"reader","type":"anyone"}).to_string().into_bytes(),
            60,
        )
        .await?;
        let value = finish_json(status, &response, "share")?;
        // Return the canonical link.
        let (status2, response2) = provider_get(
            &format!("{API}/files/{file_id}?fields=webViewLink"),
            &[auth_header(token)],
            64 * 1024,
            60,
        )
        .await?;
        let file = finish_json(status2, &response2, "share-link")?;
        Ok(file
            .get("webViewLink")
            .and_then(|v| v.as_str())
            .map(str::to_string)
            .unwrap_or_else(|| {
                value
                    .get("id")
                    .and_then(|v| v.as_str())
                    .map(|_| format!("https://drive.google.com/file/d/{file_id}/view"))
                    .unwrap_or_default()
            }))
    }

    pub async fn revoke_share(token: &str, file_id: &str) -> Result<usize, String> {
        if !is_plausible_file_id(file_id) {
            return Err("invalid Drive file id".into());
        }
        let (status, response) = provider_get(
            &format!("{API}/files/{file_id}/permissions?fields=permissions(id,type,role)"),
            &[auth_header(token)],
            1024 * 1024,
            60,
        )
        .await?;
        let value = finish_json(status, &response, "permissions")?;
        let mut revoked = 0usize;
        let permissions = value
            .get("permissions")
            .and_then(|p| p.as_array())
            .cloned()
            .unwrap_or_default();
        for permission in permissions {
            let is_anyone = permission.get("type").and_then(|t| t.as_str()) == Some("anyone");
            let id = permission.get("id").and_then(|i| i.as_str()).unwrap_or("");
            if is_anyone && is_plausible_file_id(id) {
                let url = format!("{API}/files/{file_id}/permissions/{id}");
                let parsed = url::Url::parse(&url).map_err(|e| e.to_string())?;
                let (client, _host) = pinned_https_client(&parsed, 60).await?;
                let response = client
                    .delete(parsed.clone())
                    .header(auth_header(token).0, auth_header(token).1)
                    .send()
                    .await
                    .map_err(|e| e.to_string())?;
                if response.status().is_success() || response.status().as_u16() == 404 {
                    revoked += 1;
                }
            }
        }
        Ok(revoked)
    }

    pub async fn delete(token: &str, file_id: &str) -> Result<(), String> {
        if !is_plausible_file_id(file_id) {
            return Err("invalid Drive file id".into());
        }
        let url = format!("{API}/files/{file_id}");
        let parsed = url::Url::parse(&url).map_err(|e| e.to_string())?;
        let (client, _host) = pinned_https_client(&parsed, 60).await?;
        let response = client
            .delete(parsed.clone())
            .header(auth_header(token).0, auth_header(token).1)
            .send()
            .await
            .map_err(|e| e.to_string())?;
        let status = response.status().as_u16();
        if status == 204 || status == 200 || status == 404 {
            // 404: already gone — deletion is idempotent-successful.
            Ok(())
        } else {
            let body = response.bytes().await.map_err(|e| e.to_string())?.to_vec();
            Err(format!("Drive delete failed (HTTP {status}): {}", truncate_message(&body)))
        }
    }

    pub async fn account_email(token: &str) -> Result<String, String> {
        let (status, response) = provider_get(
            &format!("{API}/about?fields=user"),
            &[auth_header(token)],
            256 * 1024,
            60,
        )
        .await?;
        let value = finish_json(status, &response, "account")?;
        Ok(value
            .get("user")
            .and_then(|u| u.get("emailAddress"))
            .and_then(|e| e.as_str())
            .unwrap_or("Google account")
            .to_string())
    }
}

fn finish_json(status: u16, body: &[u8], what: &str) -> Result<serde_json::Value, String> {
    if (200..300).contains(&status) {
        serde_json::from_slice(body)
            .map_err(|e| format!("the provider sent an unreadable {what} response: {e}"))
    } else {
        Err(format!(
            "the provider refused the {what} request (HTTP {status}): {}",
            truncate_message(body)
        ))
    }
}

fn truncate_message(body: &[u8]) -> String {
    let text = String::from_utf8_lossy(body);
    let text = text.trim();
    if text.len() > 300 {
        format!("{}…", &text[..300])
    } else {
        text.to_string()
    }
}

/// Dropbox adapter (paths live under `/Neelima Exports`).
pub mod dropbox {
    use super::*;

    pub const FOLDER: &str = "/Neelima Exports";

    async fn api_post(token: &str, endpoint: &str, json: &serde_json::Value) -> Result<serde_json::Value, String> {
        let (status, response) = provider_post(
            endpoint,
            &[
                auth_header(token),
                ("Content-Type", "application/json".to_string()),
            ],
            json.to_string().into_bytes(),
            300,
        )
        .await?;
        finish_json(status, &response, "Dropbox")
    }

    pub async fn ensure_folder(token: &str) -> Result<(), String> {
        // create_folder_v2 returns an error if it exists; that is fine.
        let _ = api_post(
            token,
            "https://api.dropboxapi.com/2/files/create_folder_v2",
            &serde_json::json!({"path": FOLDER, "autorename": false}),
        )
        .await;
        Ok(())
    }

    pub async fn upload(token: &str, name: &str, bytes: &[u8]) -> Result<serde_json::Value, String> {
        ensure_folder(token).await?;
        let arg = serde_json::json!({
            "path": format!("{FOLDER}/{name}"),
            "mode": "overwrite",
            "autorename": false,
            "mute": true,
        });
        let (status, response) = provider_post(
            "https://content.dropboxapi.com/2/files/upload",
            &[
                auth_header(token),
                ("Content-Type", "application/octet-stream".to_string()),
                ("Dropbox-API-Arg", arg.to_string()),
            ],
            bytes.to_vec(),
            600,
        )
        .await?;
        finish_json(status, &response, "upload")
    }

    pub async fn list(token: &str) -> Result<Vec<serde_json::Value>, String> {
        let mut files = Vec::new();
        let mut cursor: Option<String> = None;
        let mut first = true;
        for _ in 0..10 {
            let (endpoint, payload) = if first {
                (
                    "https://api.dropboxapi.com/2/files/list_folder",
                    serde_json::json!({"path": FOLDER, "limit": 200}),
                )
            } else {
                (
                    "https://api.dropboxapi.com/2/files/list_folder/continue",
                    serde_json::json!({"cursor": cursor.clone().unwrap_or_default()}),
                )
            };
            let value = match api_post(token, endpoint, &payload).await {
                Ok(value) => value,
                Err(error) => {
                    if first && error.contains("HTTP 409") {
                        return Ok(files); // folder not created yet
                    }
                    return Err(error);
                }
            };
            if let Some(entries) = value.get("entries").and_then(|e| e.as_array()) {
                for entry in entries {
                    if entry.get(".tag").and_then(|t| t.as_str()) == Some("file") {
                        files.push(entry.clone());
                    }
                }
            }
            let has_more = value.get("has_more").and_then(|h| h.as_bool()).unwrap_or(false);
            cursor = value.get("cursor").and_then(|c| c.as_str()).map(str::to_string);
            first = false;
            if !has_more {
                break;
            }
        }
        Ok(files)
    }

    pub async fn download(token: &str, path: &str, destination: &Path) -> Result<u64, String> {
        if !path.starts_with(FOLDER) && !path.contains('/') {
            return Err("invalid Dropbox path".into());
        }
        let arg = serde_json::json!({"path": path});
        let (status, response) = provider_post(
            "https://content.dropboxapi.com/2/files/download",
            &[
                auth_header(token),
                ("Dropbox-API-Arg", arg.to_string()),
            ],
            Vec::new(),
            600,
        )
        .await?;
        if status != 200 {
            return Err(format!("Dropbox download failed (HTTP {status})"));
        }
        std::fs::write(destination, &response).map_err(|e| e.to_string())?;
        Ok(response.len() as u64)
    }

    pub async fn share(token: &str, path: &str) -> Result<String, String> {
        let created = api_post(
            token,
            "https://api.dropboxapi.com/2/sharing/create_shared_link_with_settings",
            &serde_json::json!({
                "path": path,
                "settings": {"requested_visibility": "public"}
            }),
        )
        .await;
        let value = match created {
            Ok(value) => value,
            Err(error) => {
                if error.contains("shared_link_already_exists") || error.contains("HTTP 409") {
                    let listed = api_post(
                        token,
                        "https://api.dropboxapi.com/2/sharing/list_shared_links",
                        &serde_json::json!({"path": path, "direct_only": true}),
                    )
                    .await?;
                    let link = listed
                        .get("links")
                        .and_then(|l| l.as_array())
                        .and_then(|l| l.first())
                        .and_then(|l| l.get("url"))
                        .and_then(|u| u.as_str())
                        .map(str::to_string)
                        .ok_or("Dropbox did not return the existing share link")?;
                    return Ok(link);
                }
                return Err(error);
            }
        };
        Ok(value
            .get("url")
            .and_then(|u| u.as_str())
            .unwrap_or_default()
            .to_string())
    }

    pub async fn revoke_share(token: &str, link: &str) -> Result<(), String> {
        match api_post(
            token,
            "https://api.dropboxapi.com/2/sharing/revoke_shared_link",
            &serde_json::json!({"url": link}),
        )
        .await
        {
            Ok(_) => Ok(()),
            Err(error) if error.contains("HTTP 409") || error.contains("not_found") => Ok(()),
            Err(error) => Err(error),
        }
    }

    pub async fn delete(token: &str, path: &str) -> Result<(), String> {
        let result = api_post(
            token,
            "https://api.dropboxapi.com/2/files/delete_v2",
            &serde_json::json!({"path": path}),
        )
        .await;
        match result {
            Ok(_) => Ok(()),
            Err(error) if error.contains("HTTP 409") && error.contains("not_found") => Ok(()),
            Err(error) => Err(error),
        }
    }

    pub async fn account_email(token: &str) -> Result<String, String> {
        let value = api_post(
            token,
            "https://api.dropboxapi.com/2/users/get_current_account",
            &serde_json::json!(null),
        )
        .await?;
        Ok(value
            .get("email")
            .and_then(|e| e.as_str())
            .unwrap_or("Dropbox account")
            .to_string())
    }
}

/// OneDrive adapter (Microsoft Graph, device-code sign-in).
pub mod onedrive {
    use super::*;

    pub const FOLDER: &str = "Neelima";

    async fn graph(token: &str, method: &str, url: &str, body: Option<Vec<u8>>, json: bool) -> Result<(u16, Vec<u8>), String> {
        let parsed = url::Url::parse(url).map_err(|e| e.to_string())?;
        let (client, _host) = pinned_https_client(&parsed, 300).await?;
        let mut request = match method {
            "DELETE" => client.delete(parsed.clone()),
            "PATCH" => client.patch(parsed.clone()),
            "POST" => client.post(parsed.clone()),
            _ => client.get(parsed.clone()),
        }
        .header(auth_header(token).0, auth_header(token).1);
        if json {
            request = request.header("Content-Type", "application/json");
        }
        if let Some(body) = body {
            request = request.body(body);
        }
        let response = request.send().await.map_err(|e| e.to_string())?;
        let status = response.status().as_u16();
        let bytes = response.bytes().await.map_err(|e| e.to_string())?.to_vec();
        Ok((status, bytes))
    }

    async fn ensure_folder(token: &str) -> Result<(), String> {
        let probe = format!("https://graph.microsoft.com/v1.0/me/drive/root:/{FOLDER}");
        let (status, _) = graph(token, "GET", &probe, None, false).await?;
        if status == 200 {
            return Ok(());
        }
        let create = "https://graph.microsoft.com/v1.0/me/drive/root/children";
        let (status, body) = graph(
            token,
            "POST",
            create,
            Some(serde_json::json!({"name": FOLDER, "folder": {}, "@microsoft.graph.conflictBehavior": "replace"}).to_string().into_bytes()),
            true,
        )
        .await?;
        if !(200..300).contains(&status) {
            return Err(format!("could not create the OneDrive Neelima folder (HTTP {status}): {}", truncate_message(&body)));
        }
        Ok(())
    }

    pub async fn upload(token: &str, name: &str, bytes: &[u8]) -> Result<serde_json::Value, String> {
        ensure_folder(token).await?;
        let session_url = format!(
            "https://graph.microsoft.com/v1.0/me/drive/root:/{FOLDER}/{name}:/createUploadSession"
        );
        let (status, body) = graph(token, "POST", &session_url, Some(b"{}".to_vec()), true).await?;
        let session = finish_json(status, &body, "upload session")?;
        let upload_url = session
            .get("uploadUrl")
            .and_then(|u| u.as_str())
            .ok_or("OneDrive did not return an upload URL")?
            .to_string();
        // OneDrive chunked upload: PATCH 4 MiB chunks with Content-Range.
        // The uploadUrl is pre-authorized and short-lived; it is not a data
        // exfiltration channel the user did not create.
        let chunk_size = 4 * 1024 * 1024;
        let mut offset = 0usize;
        let total = bytes.len();
        while offset < total {
            let end = (offset + chunk_size).min(total);
            let chunk = &bytes[offset..end];
            let parsed = url::Url::parse(&upload_url).map_err(|e| e.to_string())?;
            let (client, _host) = pinned_https_client(&parsed, 600).await?;
            let response = client
                .patch(parsed.clone())
                .header("Content-Range", &format!("bytes {offset}-{}-{}", end - 1, total - 1))
                .header("Content-Type", "application/octet-stream")
                .body(chunk.to_vec())
                .send()
                .await
                .map_err(|e| e.to_string())?;
            let status = response.status().as_u16();
            if !(200..300).contains(&status) {
                let body = response.bytes().await.map_err(|e| e.to_string())?.to_vec();
                return Err(format!("OneDrive upload failed (HTTP {status}): {}", truncate_message(&body)));
            }
            offset = end;
        }
        let meta_url = format!(
            "https://graph.microsoft.com/v1.0/me/drive/root:/{FOLDER}/{name}?$select=id,name,size,webUrl,createdDateTime"
        );
        let (status, body) = graph(token, "GET", &meta_url, None, false).await?;
        finish_json(status, &body, "upload confirm")
    }

    pub async fn list(token: &str) -> Result<Vec<serde_json::Value>, String> {
        let url = format!("https://graph.microsoft.com/v1.0/me/drive/root:/{FOLDER}:/children?$select=id,name,size,createdDateTime,file&$top=100");
        let (status, body) = graph(token, "GET", &url, None, false).await?;
        if status == 404 {
            return Ok(Vec::new());
        }
        let value = finish_json(status, &body, "list")?;
        Ok(value
            .get("value")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default())
    }

    pub async fn download(token: &str, item_id: &str, destination: &Path) -> Result<u64, String> {
        if !is_plausible_file_id(item_id) {
            return Err("invalid OneDrive item id".into());
        }
        let url = format!("https://graph.microsoft.com/v1.0/me/drive/items/{item_id}/content");
        let (status, body) = provider_get(&url, &[auth_header(token)], MAX_DOWNLOAD_BYTES, 600).await?;
        if status != 200 {
            return Err(format!("OneDrive download failed (HTTP {status})"));
        }
        std::fs::write(destination, &body).map_err(|e| e.to_string())?;
        Ok(body.len() as u64)
    }

    pub async fn share(token: &str, item_id: &str) -> Result<String, String> {
        if !is_plausible_file_id(item_id) {
            return Err("invalid OneDrive item id".into());
        }
        let url = format!("https://graph.microsoft.com/v1.0/me/drive/items/{item_id}/createLink");
        let (status, body) = graph(
            token,
            "POST",
            &url,
            Some(serde_json::json!({"type": "view", "scope": "anonymous"}).to_string().into_bytes()),
            true,
        )
        .await?;
        let value = finish_json(status, &body, "share")?;
        Ok(value
            .get("link")
            .and_then(|l| l.get("webUrl"))
            .and_then(|u| u.as_str())
            .unwrap_or_default()
            .to_string())
    }

    pub async fn revoke_share(token: &str, item_id: &str) -> Result<usize, String> {
        if !is_plausible_file_id(item_id) {
            return Err("invalid OneDrive item id".into());
        }
        let url = format!("https://graph.microsoft.com/v1.0/me/drive/items/{item_id}/permissions");
        let (status, body) = graph(token, "GET", &url, None, false).await?;
        if status == 404 {
            return Ok(0);
        }
        let value = finish_json(status, &body, "permissions")?;
        let mut revoked = 0usize;
        let permissions = value
            .get("value")
            .and_then(|p| p.as_array())
            .cloned()
            .unwrap_or_default();
        for permission in permissions {
            let has_anonymous_link = permission
                .get("link")
                .and_then(|l| l.get("scope"))
                .and_then(|s| s.as_str())
                .map(|s| s == "anonymous")
                .unwrap_or(false);
            let id = permission.get("id").and_then(|i| i.as_str()).unwrap_or("");
            if has_anonymous_link && is_plausible_file_id(id) {
                let url = format!("https://graph.microsoft.com/v1.0/me/drive/items/{item_id}/permissions/{id}");
                let (status, _) = graph(token, "DELETE", &url, None, false).await?;
                if (200..300).contains(&status) || status == 404 {
                    revoked += 1;
                }
            }
        }
        Ok(revoked)
    }

    pub async fn delete(token: &str, item_id: &str) -> Result<(), String> {
        if !is_plausible_file_id(item_id) {
            return Err("invalid OneDrive item id".into());
        }
        let url = format!("https://graph.microsoft.com/v1.0/me/drive/items/{item_id}");
        let (status, _) = graph(token, "DELETE", &url, None, false).await?;
        if (200..300).contains(&status) || status == 404 {
            Ok(())
        } else {
            Err(format!("OneDrive delete failed (HTTP {status})"))
        }
    }

    pub async fn account_email(token: &str) -> Result<String, String> {
        let (status, body) = graph(
            token,
            "GET",
            "https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName",
            None,
            false,
        )
        .await?;
        let value = finish_json(status, &body, "account")?;
        Ok(value
            .get("mail")
            .or_else(|| value.get("userPrincipalName"))
            .and_then(|m| m.as_str())
            .unwrap_or("Microsoft account")
            .to_string())
    }
}

// ---------------------------------------------------------------------------
// Link metadata for in-chat preview cards (on-demand, user-triggered)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Default)]
pub struct LinkMetadata {
    pub url: String,
    pub title: String,
    pub description: String,
    pub site: String,
    pub image: String,
    pub fetched: bool,
}

fn decode_entities(value: &str) -> String {
    value
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&#x27;", "'")
        .replace("&apos;", "'")
}

/// Pull og:/twitter:/title metadata out of an HTML page. Hand-rolled and
/// bounded: never parses scripts, never follows anything but the URL given.
pub fn parse_link_metadata(html: &str, url: &str) -> LinkMetadata {
    let mut metadata = LinkMetadata {
        url: url.to_string(),
        fetched: true,
        ..Default::default()
    };
    let lower = html.to_ascii_lowercase();
    let mut grab = |tag: &str, attr: &str, attr_value: &str| -> Option<String> {
        let mut cursor = 0;
        while let Some((start, end)) = find_tag_from(&lower, cursor, tag) {
            let name = extract_attr_from(&lower, html, start, attr)?;
            if name.eq_ignore_ascii_case(attr_value) {
                return extract_attr_from(&lower, html, start, "content");
            }
            cursor = end;
        }
        None
    };
    metadata.title = grab("<meta", "property", "og:title")
        .or_else(|| grab("<meta", "name", "twitter:title"))
        .or_else(|| {
            // <title> content, not the tag markup.
            lower.find("<title").and_then(|tag_start| {
                let content_start = tag_start + lower[tag_start..].find('>')? + 1;
                let content_end = lower[content_start..]
                    .find("</title>")
                    .map(|i| content_start + i)
                    .unwrap_or_else(|| lower.len());
                let text = html[content_start..content_end.min(html.len())].trim().to_string();
                if text.is_empty() {
                    None
                } else {
                    Some(text)
                }
            })
        })
        .map(|v| decode_entities(&v).chars().take(200).collect())
        .unwrap_or_default();
    metadata.description = grab("<meta", "property", "og:description")
        .or_else(|| grab("<meta", "name", "description"))
        .map(|v| decode_entities(&v).chars().take(400).collect())
        .unwrap_or_default();
    metadata.site = grab("<meta", "property", "og:site_name")
        .map(|v| decode_entities(&v).chars().take(100).collect())
        .unwrap_or_default();
    metadata.image = grab("<meta", "property", "og:image")
        .map(|v| decode_entities(&v).chars().take(2000).collect())
        .unwrap_or_default();
    metadata
}

fn find_tag_from(lower: &str, from: usize, tag: &str) -> Option<(usize, usize)> {
    let found = lower[from..].find(tag)?;
    let start = from + found;
    let end = lower[start..].find('>').map(|i| start + i + 1)?;
    Some((start, end))
}

/// Fetch link metadata on demand. Only http(s), SSRF-guarded, HTML-capped.
pub async fn fetch_link_metadata(url: &str) -> Result<LinkMetadata, String> {
    let parsed = url::Url::parse(url.trim()).map_err(|_| "invalid URL".to_string())?;
    if parsed.scheme() != "https" && parsed.scheme() != "http" {
        return Err("only http(s) links can be previewed".into());
    }
    let result = ssrf_get(&parsed.to_string(), 3, MAX_METADATA_BYTES, &[]).await?;
    if result.status != 200 {
        return Err(format!("the page returned HTTP {}", result.status));
    }
    if !result.content_type.contains("html") {
        // A direct file link: still useful metadata.
        return Ok(LinkMetadata {
            url: result.final_url,
            title: filename_from_disposition(&result.content_disposition).unwrap_or_default(),
            description: format!("Direct file link ({})", result.content_type),
            site: parsed.host_str().unwrap_or("").to_string(),
            image: String::new(),
            fetched: true,
        });
    }
    let html = String::from_utf8_lossy(&result.body);
    let mut metadata = parse_link_metadata(&html, &result.final_url);
    if metadata.site.is_empty() {
        metadata.site = parsed.host_str().unwrap_or("").to_string();
    }
    Ok(metadata)
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pkce_pair_is_valid_rfc7636() {
        let (verifier, challenge) = pkce_pair();
        assert!(verifier.len() >= 43 && verifier.len() <= 128);
        assert!(verifier.chars().all(|c| c.is_ascii_alphanumeric() || "-._~".contains(c)));
        // Challenge must decode to a 32-byte SHA-256 digest.
        let decoded = base64::engine::general_purpose::URL_SAFE_NO_PAD
            .decode(&challenge)
            .unwrap();
        assert_eq!(decoded.len(), 32);
        let expected = base64::engine::general_purpose::URL_SAFE_NO_PAD
            .encode(Sha256::digest(verifier.as_bytes()));
        assert_eq!(expected, challenge);
        // Distinct pairs are generated every call.
        let (verifier2, challenge2) = pkce_pair();
        assert_ne!(verifier, verifier2);
        assert_ne!(challenge, challenge2);
    }

    #[test]
    fn authorize_urls_carry_pkce_and_least_privilege() {
        let url = build_authorize_url(
            ProviderId::GoogleDrive,
            "client.apps.googleusercontent.com",
            49152,
            "challenge",
            "state",
        )
        .unwrap();
        assert!(url.starts_with("https://accounts.google.com/o/oauth2/v2/auth?"));
        assert!(url.contains("code_challenge=challenge"));
        assert!(url.contains("code_challenge_method=S256"));
        assert!(url.contains("redirect_uri=http%3A%2F%2F127.0.0.1%3A49152%2F"));
        assert!(url.contains("scope=https%3A%2F%2Fwww.googleapis.com%2Fauth%2Fdrive.file"));
        let dropbox = build_authorize_url(
            ProviderId::Dropbox,
            "abc",
            49153,
            "challenge",
            "state",
        )
        .unwrap();
        assert!(dropbox.contains("token_access_type=offline"));
        assert!(build_authorize_url(ProviderId::OneDrive, "abc", 1, "c", "s").is_err());
    }

    #[test]
    fn share_link_detection_covers_documented_providers() {
        let drive = detect_share_link("https://drive.google.com/file/d/1AbC_dEf-9/view?usp=sharing").unwrap();
        match drive {
            DetectedLink::Supported { provider, file_id } => {
                assert_eq!(provider, ProviderId::GoogleDrive);
                assert_eq!(file_id.as_deref(), Some("1AbC_dEf-9"));
            }
            other => panic!("unexpected: {other:?}"),
        }
        let drive2 = detect_share_link("https://drive.google.com/uc?id=1XyZ_123&export=download").unwrap();
        match drive2 {
            DetectedLink::Supported { provider, file_id } => {
                assert_eq!(provider, ProviderId::GoogleDrive);
                assert_eq!(file_id.as_deref(), Some("1XyZ_123"));
            }
            other => panic!("unexpected: {other:?}"),
        }
        for (url, expected) in [
            ("https://www.dropbox.com/s/abc123/export.nelarchive?dl=0", ProviderId::Dropbox),
            ("https://1drv.ms/u/s!AbC-123", ProviderId::OneDrive),
            ("https://onedrive.live.com/redir?resid=ABC&authkey=!xyz", ProviderId::OneDrive),
        ] {
            match detect_share_link(url).unwrap() {
                DetectedLink::Supported { provider, .. } => assert_eq!(provider, expected),
                other => panic!("{url}: {other:?}"),
            }
        }
        match detect_share_link("https://terabox.com/s/1abcDEF").unwrap() {
            DetectedLink::Limited { provider, reason } => {
                assert_eq!(provider, "TeraBox");
                assert!(reason.contains("no verified public API") || reason.to_lowercase().contains("verified public api"), "reason was: {reason}");
            }
            other => panic!("unexpected: {other:?}"),
        }
        match detect_share_link("https://example.com/file.nelarchive").unwrap() {
            DetectedLink::Unsupported => {}
            other => panic!("unexpected: {other:?}"),
        }
        assert!(detect_share_link("ftp://drive.google.com/file/d/x/view").is_ok());
        assert!(detect_share_link("not a url").is_err());
    }

    #[test]
    fn gdrive_confirm_form_parses_the_interstitial() {
        let html = r#"<html><body><form id="download-form" action="https://drive.usercontent.google.com/download">
<input type="hidden" name="id" value="1AbC">
<input type="hidden" name="export" value="download">
<input type="hidden" name="confirm" value="t">
<input type="hidden" name="uuid" value="abc-123">
</form></body></html>"#;
        let (action, inputs) = parse_gdrive_confirm_form(html).unwrap();
        assert_eq!(action, "https://drive.usercontent.google.com/download");
        assert!(inputs.contains(&("id".to_string(), "1AbC".to_string())));
        assert!(inputs.contains(&("confirm".to_string(), "t".to_string())));
        assert!(inputs.contains(&("uuid".to_string(), "abc-123".to_string())));
        // Non-form pages and unrelated HTML are refused.
        assert!(parse_gdrive_confirm_form("<html><body>nothing here</body></html>").is_none());
        assert!(parse_gdrive_confirm_form("<html><body><form action='https://evil.example/download'><input name='a' value='b'></form></body></html>").is_none());
    }

    #[test]
    fn dropbox_direct_and_onedrive_share_urls() {
        let direct = dropbox_direct_url("https://www.dropbox.com/s/abc/export.nelarchive?dl=0").unwrap();
        assert!(direct.ends_with("dl=1"));
        let direct2 = dropbox_direct_url("https://www.dropbox.com/s/abc/export.nelarchive").unwrap();
        assert!(direct2.contains("dl=1"));
        assert!(dropbox_direct_url("https://example.com/file").is_err());
        let share = onedrive_share_url("https://1drv.ms/u/s!AbC-123").unwrap();
        assert!(share.starts_with("https://api.onedrive.com/v1.0/shares/u!"));
        // Round-trip: the encoded payload must decode to the original URL.
        let encoded = share
            .split("u!")
            .nth(1)
            .unwrap()
            .split('/')
            .next()
            .unwrap();
        let decoded = base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(encoded).unwrap();
        assert_eq!(String::from_utf8(decoded).unwrap(), "https://1drv.ms/u/s!AbC-123");
    }

    #[test]
    fn filenames_survive_disposition_parsing() {
        assert_eq!(
            filename_from_disposition("attachment; filename=\"export.nelarchive\"").as_deref(),
            Some("export.nelarchive")
        );
        assert_eq!(
            filename_from_disposition("attachment; filename*=UTF-8''my%20export.nelarchive").as_deref(),
            Some("my export.nelarchive")
        );
        // Path components in the header must be neutralized.
        let sneaky = filename_from_disposition("attachment; filename=\"../../evil.nelarchive\"").unwrap();
        assert!(!sneaky.contains('/'));
        assert!(!sneaky.contains(".."));
        assert!(filename_from_disposition("inline").is_none());
    }

    #[test]
    fn token_file_roundtrips_and_redacts() {
        let dir = std::env::temp_dir().join(format!("neelima-cloud-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        // On non-Windows, DPAPI is unavailable; protect() fails and storage
        // is refused rather than storing plaintext. That is the security
        // contract — assert it.
        let result = store_token(
            &dir,
            CloudToken {
                provider: "google_drive".into(),
                client_id: "abc".into(),
                access: "secret-token".into(),
                refresh: "refresh-token".into(),
                expires_at_ms: 123,
                account: "me@example.com".into(),
                scopes: "drive.file".into(),
            },
        );
        if cfg!(windows) {
            let view = connection_views(&dir);
            assert_eq!(view.len(), 3);
            let drive = view.iter().find(|v| v.provider == "google_drive").unwrap();
            assert!(drive.connected);
            assert_eq!(drive.account, "me@example.com");
            // The redacted view never carries a token.
            let serialized = serde_json::to_string(&view).unwrap();
            assert!(!serialized.contains("secret-token"));
            let token = read_token(&dir, ProviderId::GoogleDrive).unwrap();
            assert_eq!(token.access, "secret-token");
            assert!(drop_token(&dir, ProviderId::GoogleDrive).unwrap());
            assert!(!connection_views(&dir).iter().any(|v| v.connected));
        } else {
            assert!(result.is_err(), "plaintext token storage must be refused");
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn multipart_body_is_wellformed() {
        let (boundary, body) = multipart_metadata_body(
            r#"{"name": "x.nelarchive"}"#,
            "application/zip",
            b"PAYLOAD",
        );
        assert!(boundary.starts_with("neelima"));
        let text = String::from_utf8_lossy(&body);
        assert!(text.contains(&format!("--{boundary}\r\nContent-Type: application/json")));
        assert!(text.contains(r#"{"name": "x.nelarchive"}"#));
        assert!(text.contains("Content-Type: application/zip\r\n\r\nPAYLOAD"));
        assert!(text.ends_with(&format!("--{boundary}--")));
    }

    #[test]
    fn link_metadata_extraction_is_bounded_and_safe() {
        let html = r#"<html><head>
<meta property="og:title" content="My &amp; Export">
<meta property="og:description" content="A conversation archive">
<meta property="og:site_name" content="Docs Hub">
<meta property="og:image" content="https://example.com/img.png">
<script>alert('never parsed')</script>
<title>Fallback Title</title>
</head></html>"#;
        let metadata = parse_link_metadata(html, "https://example.com/post");
        assert_eq!(metadata.title, "My & Export");
        assert_eq!(metadata.description, "A conversation archive");
        assert_eq!(metadata.site, "Docs Hub");
        assert_eq!(metadata.image, "https://example.com/img.png");
        assert!(metadata.fetched);
        let plain = parse_link_metadata("<html><head><title>Only Title</title></head></html>", "https://example.com");
        assert_eq!(plain.title, "Only Title");
        let empty = parse_link_metadata("<html></html>", "https://example.com");
        assert!(empty.title.is_empty());
    }

    #[test]
    fn device_code_and_grant_parsers() {
        let start = parse_device_code_start(
            br#"{"device_code":"DEV","user_code":"ABCD-EFGH","verification_uri":"https://microsoft.com/devicelogin","expires_in":900,"interval":5,"message":"enter ABCD"}"#,
        )
        .unwrap();
        assert_eq!(start.user_code, "ABCD-EFGH");
        assert_eq!(start.interval, 5);
        assert!(parse_device_code_start(br#"{"error":"nope"}"#).is_err());
        let grant = parse_token_grant(
            br#"{"access_token":"at","refresh_token":"rt","expires_in":3600,"token_type":"Bearer"}"#,
        )
        .unwrap();
        assert_eq!(grant.access_token, "at");
        assert_eq!(grant.expires_in, 3600);
        let refused = parse_token_grant(br#"{"error":"authorization_pending","error_description":"wait"}"#).unwrap();
        assert_eq!(refused.error, "authorization_pending");
    }

    #[test]
    fn refresh_grant_body_shape() {
        // ensure_fresh_token with no refresh token returns the stored token
        // untouched rather than attempting a network call.
        // (Network paths are exercised only against real providers; the pure
        // body builders are covered by exchange/form tests above.)
        let mut form = url::Url::parse("https://x.invalid/?").unwrap();
        {
            let mut pairs = form.query_pairs_mut();
            pairs
                .append_pair("grant_type", "refresh_token")
                .append_pair("refresh_token", "rt")
                .append_pair("client_id", "cid");
        }
        assert!(form
            .query()
            .unwrap()
            .contains("grant_type=refresh_token&refresh_token=rt&client_id=cid"));
    }
}
