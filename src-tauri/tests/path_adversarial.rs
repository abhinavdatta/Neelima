//! AIQ-1 Track B — adversarial path-safety regression tests.
//!
//! These pin the workspace-confinement and credential-policy invariants that
//! the AIQ-1 audit identified as under-tested. Cross-platform cases run
//! everywhere; Windows-only oddities (drive-relative paths, UNC paths, mixed
//! separators) are `#[cfg(windows)]`. Nothing here needs elevated privileges.

use neelima_lib::sec::policy;
use neelima_lib::workspace::Workspace;

fn ws(name: &str) -> Workspace {
    let dir = std::env::temp_dir().join(format!(
        "neelima-aiq1-path-{name}-{}",
        std::process::id()
    ));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    Workspace::open(&dir).unwrap()
}

/// Reserved Windows device names are rejected on every platform: the check in
/// `Workspace::resolve` is unconditional, and creating such a file would be
/// at best confusing and at worst a device write on Windows.
#[test]
fn reserved_device_names_are_rejected() {
    let w = ws("device-names");
    for rel in ["CON.txt", "NUL.", "COM1.txt", "LPT9.log", "AUX.md"] {
        assert!(
            w.resolve(rel).is_err(),
            "reserved device name must be refused: {rel}"
        );
    }
}

/// Absolute paths outside the workspace are refused (canonical check, not a
/// string prefix check). The temp dir's parent is guaranteed outside the
/// workspace root because the workspace root is a fresh directory.
#[test]
fn absolute_paths_outside_the_workspace_are_refused() {
    let w = ws("absolute-outside");
    let outside = std::env::temp_dir();
    let rel = outside.join("definitely-not-inside.txt");
    assert!(
        w.resolve(rel.to_string_lossy().as_ref()).is_err(),
        "absolute path outside the root must be refused"
    );
}

/// The credential policy classifies the name Win32 will actually use: padded
/// aliases ("secrets.json ", ".env ") must stay sensitive. (The classifier
/// itself is also unit-tested inside sec.rs; this pins it through the public
/// API the rest of the app uses.)
#[test]
fn padded_credential_aliases_stay_sensitive() {
    assert!(policy::is_sensitive_rel("secrets.json "));
    assert!(policy::is_sensitive_rel(".env "));
    assert!(policy::is_sensitive_rel(".env."));
    assert!(policy::is_sensitive_rel("id_rsa."));
    assert!(!policy::is_sensitive_rel("notes.txt."));
}

/// Hard-link creation is gated like symlink creation: a hard link planted
/// inside the workspace pointing at an outside file is invisible to the
/// confinement check, so the command that CREATES it must always ask.
#[test]
fn hardlink_creation_always_asks() {
    let guard = neelima_lib::sec::CommandGuard::new(&[], &[]).unwrap();
    assert!(guard.needs_ask("fsutil hardlink create C:\\outside D:\\inside"));
    assert!(guard.needs_ask(
        "powershell -Command New-Item -ItemType HardLink -Path a.txt -Target b.txt"
    ));
    // mklink was already gated; pinned here so the pair stays together.
    assert!(guard.needs_ask("cmd /c mklink link.txt target.txt"));
    // Ordinary work stays quiet.
    assert!(!guard.needs_ask("cargo build"));
    assert!(!guard.needs_ask("git status"));
}

/// Windows-only path shapes. Defensive on purpose: every case asserts the
/// invariant (never resolve outside the root), accepting either refusal or a
/// correctly confined resolution.
#[cfg(windows)]
mod windows_only {
    use super::ws;
    use neelima_lib::workspace::Workspace;

    /// A drive-relative path ("C:foo") must never canonicalize to the drive's
    /// current directory outside the workspace. Refusal is expected; the
    /// assertion also holds if a future implementation resolves it inside.
    #[test]
    fn drive_relative_paths_stay_confined() {
        let w = ws("drive-relative");
        match w.resolve("C:foo") {
            Ok(p) => assert!(
                p.starts_with(w.root()),
                "drive-relative path resolved outside the workspace: {p:?}"
            ),
            Err(_) => {}
        }
    }

    /// UNC paths to a share are refused (they cannot be confined to a local
    /// root and must not trigger a network probe as a side effect of a task).
    #[test]
    fn unc_paths_are_refused() {
        let w = ws("unc");
        assert!(w.resolve(r"\\server\share\file.txt").is_err());
    }

    /// Mixed separators name the same file as forward slashes; the resolved
    /// path must be identical and inside the root.
    #[test]
    fn mixed_separators_resolve_identically() {
        let w = ws("mixed-separators");
        let a = w.resolve("src/main.rs").unwrap();
        let b = w.resolve(r"src\main.rs").unwrap();
        assert_eq!(a, b, "separator style must not change the target");
        assert!(a.starts_with(w.root()));
    }
}
