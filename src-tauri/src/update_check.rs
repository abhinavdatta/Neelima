//! Update check for the About panel.
//!
//! The check runs ONLY when the user presses "Check for updates" in
//! Settings → About. There is no timer, no startup ping and no background
//! request: an offline machine simply never contacts GitHub. The request
//! targets the GitHub REST API's `releases/latest` endpoint for the app
//! repository, which returns the newest published release (drafts and
//! pre-releases excluded). Nothing is stored: the result is returned to
//! the webview and forgotten.
//!
//! The panel then links to the release page (opened through the existing,
//! github.com-validated `ui_open_github` command). Installing still happens
//! through the release page's installer download, which keeps the app's
//! CSP, capabilities and signing story unchanged.

use serde::Serialize;
use tauri::Webview;

/// The app's public GitHub repository, `owner/name`. The About panel and the
/// critical-error reporter share this repository.
pub const UPDATE_REPO_API: &str = "https://api.github.com/repos/abhinavdatta/Neelima/releases/latest";
const USER_AGENT: &str = concat!("Neelima-UpdateCheck/", env!("CARGO_PKG_VERSION"));
const REQUEST_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(15);
/// The release notes excerpt shown in the panel, cut at a whitespace.
const NOTES_EXCERPT_CHARS: usize = 280;

#[derive(Debug, Clone, Serialize)]
pub struct UpdateCheck {
    pub current: String,
    pub latest_tag: Option<String>,
    pub release_name: Option<String>,
    pub published_at: Option<String>,
    pub release_url: Option<String>,
    pub newer: bool,
    pub notes_excerpt: Option<String>,
    pub installer_asset: Option<String>,
    pub installer_size: Option<u64>,
}

/// True when `candidate` (a release tag such as "v2.8.1" or "2.8.1") is a
/// strictly newer semantic version than `current` (e.g. "2.8.0").
///
/// Numeric components compare numerically (so 2.10 > 2.9), missing
/// components count as 0, a pre-release suffix (`-rc1`, `-beta`) sorts
/// before the same version without one, and anything that does not start
/// with a number is never newer.
pub fn version_newer(candidate: &str, current: &str) -> bool {
    let candidate = parse_version(candidate);
    let current = parse_version(current);
    match (candidate, current) {
        (Some(candidate), Some(current)) => parsed_greater(&candidate, &current),
        _ => false,
    }
}

/// Parse a version string into comparable numeric components plus an
/// optional pre-release suffix. Returns None when the string has no
/// leading number.
fn parse_version(value: &str) -> Option<(Vec<u64>, Option<String>)> {
    let trimmed = value.trim().trim_start_matches(['v', 'V']);
    let (core, suffix) = match trimmed.split_once('-') {
        Some((core, suffix)) => (core, Some(suffix.trim().to_owned())),
        None => (trimmed, None),
    };
    if core.is_empty() {
        return None;
    }
    let mut parts = Vec::new();
    for component in core.split('.') {
        let digits = component.chars().take_while(|c| c.is_ascii_digit()).collect::<String>();
        if digits.is_empty() {
            return None;
        }
        parts.push(digits.parse::<u64>().ok()?);
    }
    Some((parts, suffix))
}

/// Compare two parsed versions with semantic-version ordering: numeric
/// components first; then a release (no suffix) outranks a pre-release,
/// and two suffixes compare lexically (rc2 > rc1).
fn parsed_greater(left: &(Vec<u64>, Option<String>), right: &(Vec<u64>, Option<String>)) -> bool {
    let (left_parts, left_suffix) = left;
    let (right_parts, right_suffix) = right;
    let len = left_parts.len().max(right_parts.len());
    for index in 0..len {
        let l = left_parts.get(index).copied().unwrap_or(0);
        let r = right_parts.get(index).copied().unwrap_or(0);
        if l != r {
            return l > r;
        }
    }
    match (left_suffix, right_suffix) {
        (None, None) => false,
        (None, Some(_)) => true,
        (Some(_), None) => false,
        (Some(a), Some(b)) => a > b,
    }
}

/// True when an asset file name looks like the Windows installer for this
/// app (NSIS `-setup.exe` or a plain `.exe`/`.msi` artifact).
pub fn is_installer_asset(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    (lower.ends_with(".exe") || lower.ends_with(".msi"))
        && !lower.contains("blockmap")
        && !lower.contains("sig")
}

fn excerpt(text: &str) -> String {
    let cleaned = text.replace("\r\n", " ").replace('\n', " ");
    let collapsed = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    if collapsed.chars().count() <= NOTES_EXCERPT_CHARS {
        return collapsed;
    }
    let cut: String = collapsed.chars().take(NOTES_EXCERPT_CHARS).collect();
    match cut.rfind(' ') {
        Some(space) => format!("{}…", &cut[..space]),
        None => format!("{cut}…"),
    }
}

#[tauri::command]
pub async fn ui_update_check(webview: Webview) -> Result<UpdateCheck, String> {
    crate::ui::guard(&webview)?;
    check_latest_release(env!("CARGO_PKG_VERSION")).await
}

pub async fn check_latest_release(current: &str) -> Result<UpdateCheck, String> {
    let response = reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(REQUEST_TIMEOUT)
        .build()
        .map_err(|e| format!("could not start the update check: {e}"))?
        .get(UPDATE_REPO_API)
        .header(reqwest::header::ACCEPT, "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| {
            if e.is_timeout() {
                "The update check timed out. Check your internet connection and try again.".to_string()
            } else if e.is_connect() {
                "Could not reach GitHub. The app works offline; the update check needs internet access.".to_string()
            } else {
                format!("The update check failed: {e}")
            }
        })?;
    let status = response.status();
    if !status.is_success() {
        return Err(match status.as_u16() {
            404 => "No published release exists in the repository yet. The owner publishes releases on the GitHub Releases page.".to_string(),
            403 => "GitHub rate limit reached for this network. Try again later.".to_string(),
            code => format!("GitHub returned HTTP {code}."),
        });
    }
    let release: serde_json::Value = response
        .json()
        .await
        .map_err(|e| format!("GitHub returned invalid JSON: {e}"))?;

    let tag = release.get("tag_name").and_then(|v| v.as_str()).map(str::to_owned);
    let installer = release
        .get("assets")
        .and_then(|v| v.as_array())
        .and_then(|assets| {
            assets
                .iter()
                .filter_map(|asset| {
                    let name = asset.get("name")?.as_str()?;
                    if !is_installer_asset(name) {
                        return None;
                    }
                    Some((
                        name.to_owned(),
                        asset.get("size").and_then(|v| v.as_u64()),
                    ))
                })
                .next()
        });
    Ok(UpdateCheck {
        current: current.to_owned(),
        newer: tag.as_deref().map(|tag| version_newer(tag, current)).unwrap_or(false),
        latest_tag: tag,
        release_name: release.get("name").and_then(|v| v.as_str()).map(str::to_owned),
        published_at: release.get("published_at").and_then(|v| v.as_str()).map(str::to_owned),
        release_url: release.get("html_url").and_then(|v| v.as_str()).map(str::to_owned),
        notes_excerpt: release.get("body").and_then(|v| v.as_str()).map(excerpt),
        installer_asset: installer.as_ref().map(|(name, _)| name.clone()),
        installer_size: installer.and_then(|(_, size)| size),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn version_compare_is_semantic_and_numeric() {
        assert!(version_newer("v2.8.1", "2.8.0"));
        assert!(version_newer("2.8.1", "v2.8.0"));
        assert!(version_newer("2.9.0", "2.8.5"));
        assert!(version_newer("2.10.0", "2.9.0"), "10 must beat 9 numerically");
        assert!(!version_newer("2.8.0", "2.8"), "2.8 and 2.8.0 are the same version");
        assert!(version_newer("3", "2.9.9"));
        assert!(!version_newer("2.8.0", "2.8.0"));
        assert!(!version_newer("v2.7.9", "2.8.0"));
        assert!(!version_newer("2.9", "2.9.1"));
        assert!(!version_newer("", "2.8.0"));
        assert!(!version_newer("abc", "2.8.0"));
        assert!(!version_newer("v2.8.0-rc1", "2.8.0"), "pre-release sorts before release");
        assert!(version_newer("v2.8.0", "2.8.0-rc1"));
        assert!(version_newer("v2.8.0-rc2", "2.8.0-rc1"), "prerelease numbers still order");
    }

    #[test]
    fn installer_assets_are_windows_installers_only() {
        assert!(is_installer_asset("Neelima_2.8.0_x64-setup.exe"));
        assert!(is_installer_asset("Neelima_2.8.0_x64_en-US.msi"));
        assert!(is_installer_asset("neelima-setup.EXE"));
        assert!(!is_installer_asset("Neelima_2.8.0_x64-setup.exe.blockmap"));
        assert!(!is_installer_asset("Neelima_2.8.0_x64-setup.exe.sig"));
        assert!(!is_installer_asset("latest.json"));
        assert!(!is_installer_asset("source.tar.gz"));
    }

    #[test]
    fn excerpt_is_single_line_and_bounded() {
        let long = "word ".repeat(200);
        let cut = excerpt(&long);
        assert!(cut.chars().count() <= NOTES_EXCERPT_CHARS + 1);
        assert!(!cut.contains('\n'));
        let short = excerpt("First line.\r\nSecond line.");
        assert_eq!(short, "First line. Second line.");
    }
}
