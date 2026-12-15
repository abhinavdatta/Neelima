#!/usr/bin/env bash
# =============================================================================
# One-command turnkey installer for the Neelima Browser Bridge (Linux/macOS).
#
#   ./scripts/install-bridge.sh                  install (build + register + enable + check)
#   ./scripts/install-bridge.sh --doctor         check everything, change nothing
#   ./scripts/install-bridge.sh --uninstall      remove the registration
#   ./scripts/install-bridge.sh --uninstall --purge   also delete the host binary
#   ./scripts/install-bridge.sh --system         register system-wide (sudo needed)
#   ./scripts/install-bridge.sh --skip-build     reuse target/release/neelima_native_host
#   ./scripts/install-bridge.sh --extension-id X override the derived extension ID
#
# The extension ID is derived from browser-extension/manifest.json ("key"),
# so it is deterministic across machines - no user input required.
# Exit codes: 0 = success, 1 = failure.
# =============================================================================
set -u

HOST_NAME="com.neelima.browser_bridge"
BINARY_NAME="neelima_native_host"
APP_IDENTIFIER="com.neelima.app"
PIPE_NAME="neelima-native-host"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
EXT_MANIFEST="$REPO_ROOT/browser-extension/manifest.json"
HOST_CRATE="$REPO_ROOT/native-host/Cargo.toml"
BUILT_BIN="$REPO_ROOT/target/release/$BINARY_NAME"

SYSTEM_INSTALL=0
DOCTOR=0
UNINSTALL=0
SKIP_BUILD=0
PURGE=0
EXT_ID=""

# ------------------------------------------------------------------ helpers
say()    { printf '%s\n' "$*"; }
step()   { printf '\n==> %s\n' "$*"; }
ok()     { printf '    [OK]   %s\n' "$*"; }
warn()   { printf '    [WARN] %s\n' "$*"; }
fail()   { printf '    [FAIL] %s\n' "$*" >&2; HAD_FAILURE=1; }
HAD_FAILURE=0

die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

sha256_of() {
    if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1
    else shasum -a 256 "$1" | cut -d' ' -f1
    fi
}

json_field() { # json_field <file> <key>  - crude but sufficient for our own manifest
    grep -o "\"$2\"[[:space:]]*:[[:space:]]*\"[^\"]*\"" "$1" | head -1 | cut -d'"' -f4
}

is_app_running() {
    pgrep -x neelima >/dev/null 2>&1 \
        || pgrep -x neelima-app >/dev/null 2>&1 \
        || pgrep -x Neelima >/dev/null 2>&1
}

# ------------------------------------------------------------- parse args
while [ $# -gt 0 ]; do
    case "$1" in
        --doctor)      DOCTOR=1 ;;
        --uninstall)   UNINSTALL=1 ;;
        --system)      SYSTEM_INSTALL=1 ;;
        --skip-build)  SKIP_BUILD=1 ;;
        --purge)       PURGE=1 ;;
        --extension-id) shift; EXT_ID="${1:-}" ;;
        --help|-h)     sed -n '2,14p' "$0"; exit 0 ;;
        *)             die "unknown option: $1 (try --help)" ;;
    esac
    shift
done

# ------------------------------------------------------------ OS detection
case "$(uname -s)" in
    Darwin)
        OS="macos"
        CHROME_DIR="$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts"
        EDGE_DIR="$HOME/Library/Application Support/Microsoft Edge/NativeMessagingHosts"
        CHROMIUM_DIR="$HOME/Library/Application Support/Chromium/NativeMessagingHosts"
        SYSTEM_CHROME_DIR="/Library/Application Support/Google/Chrome/NativeMessagingHosts"
        SYSTEM_EDGE_DIR="/Library/Application Support/Microsoft Edge/NativeMessagingHosts"
        BIN_DIR="$HOME/.local/bin"
        CONFIG_DIR="$HOME/Library/Application Support/$APP_IDENTIFIER"
        ;;
    Linux)
        OS="linux"
        CHROME_DIR="$HOME/.config/google-chrome/NativeMessagingHosts"
        EDGE_DIR="$HOME/.config/microsoft-edge/NativeMessagingHosts"
        CHROMIUM_DIR="$HOME/.config/chromium/NativeMessagingHosts"
        SYSTEM_CHROME_DIR="/etc/opt/chrome/native-messaging-hosts"
        SYSTEM_EDGE_DIR="/etc/opt/edge/native-messaging-hosts"
        BIN_DIR="$HOME/.local/bin"
        CONFIG_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/$APP_IDENTIFIER"
        ;;
    *)
        die "unsupported OS: $(uname -s)"
        ;;
esac

SETTINGS_PATH="$CONFIG_DIR/settings.json"
if [ "$SYSTEM_INSTALL" = "1" ]; then
    TARGET_DIRS=("$SYSTEM_CHROME_DIR" "$SYSTEM_EDGE_DIR")
    BIN_DIR="/usr/local/bin"
else
    TARGET_DIRS=("$CHROME_DIR" "$EDGE_DIR" "$CHROMIUM_DIR")
fi
INSTALLED_BIN="$BIN_DIR/$BINARY_NAME"

# ------------------------------------------- deterministic extension ID
derive_extension_id() {
    # Chrome derives an unpacked extension's ID from the manifest "key":
    # SHA256 of the DER bytes, first 16 bytes, each hex NIBBLE mapped a..p.
    [ -f "$EXT_MANIFEST" ] || die "missing $EXT_MANIFEST"
    KEY_LINE=$(grep -o '"key"[[:space:]]*:[[:space:]]*"[^"]*"' "$EXT_MANIFEST" | head -1) \
        || die 'manifest.json has no "key" field'
    KEY_B64=$(printf '%s' "$KEY_LINE" | cut -d'"' -f4)
    [ -n "$KEY_B64" ] || die 'manifest.json has no "key" field'

    if command -v python3 >/dev/null 2>&1; then
        EXT_ID=$(python3 - "$KEY_B64" <<'PYEOF'
import base64, hashlib, sys
h = hashlib.sha256(base64.b64decode(sys.argv[1])).hexdigest()[:32]
print(''.join(chr(ord('a') + int(c, 16)) for c in h))
PYEOF
)
    else
        # openssl + coreutils fallback: decode DER, hash it, map nibbles a..p.
        TMP_DER="$(mktemp "${TMPDIR:-/tmp}/neelima-key.XXXXXX")"
        printf '%s' "$KEY_B64" | openssl base64 -d -A > "$TMP_DER" 2>/dev/null || {
            rm -f "$TMP_DER"; die 'cannot decode the manifest key (need python3 or openssl)'; }
        HEX=$(sha256_of "$TMP_DER" | head -c 32)
        rm -f "$TMP_DER"
        [ ${#HEX} -eq 32 ] || die 'cannot hash the manifest key (need python3 or a sha256 tool)'
        EXT_ID=$(printf '%s' "$HEX" | tr '0-9a-f' 'abcdefghijklmnop')
    fi
    [ ${#EXT_ID} -eq 32 ] || die "derived extension ID looks wrong: '$EXT_ID'"
}

# ---------------------------------------------------------------- preflight
preflight() {
    step 'Preflight'
    [ -f "$EXT_MANIFEST" ] && ok "found browser-extension/manifest.json" || { fail "missing $EXT_MANIFEST"; return 1; }
    [ -f "$HOST_CRATE" ] && ok "found native-host/Cargo.toml" || { fail "missing $HOST_CRATE"; return 1; }
    if command -v cargo >/dev/null 2>&1; then
        ok "cargo $(cargo --version | cut -d' ' -f2)"
    elif [ "$UNINSTALL" = "1" ]; then
        ok 'cargo not found - not needed for uninstall'
    elif [ "$DOCTOR" = "1" ]; then
        warn 'cargo not found - only needed for a fresh build'
    elif [ "$SKIP_BUILD" = "1" ]; then
        warn 'cargo not found, continuing because --skip-build was given'
    else
        fail 'cargo not found on PATH - install the Rust toolchain (rustup) first'
        return 1
    fi
    FOUND_BROWSERS=""
    [ -d "$(dirname "$CHROME_DIR")" ] && FOUND_BROWSERS="$FOUND_BROWSERS Chrome"
    [ -d "$(dirname "$EDGE_DIR")" ] && FOUND_BROWSERS="$FOUND_BROWSERS Edge"
    [ -d "$(dirname "$CHROMIUM_DIR")" ] && FOUND_BROWSERS="$FOUND_BROWSERS Chromium"
    if [ -n "$FOUND_BROWSERS" ]; then ok "browser profile(s):$FOUND_BROWSERS"
    else warn 'no Chrome/Edge/Chromium profile found yet - registration will still be written'
    fi
    return 0
}

# -------------------------------------------------------------------- build
build_host() {
    step 'Building native messaging host (release)'
    if [ "$SKIP_BUILD" = "1" ]; then
        [ -f "$BUILT_BIN" ] && { ok "reusing existing $BUILT_BIN"; return 0; }
        fail "--skip-build given but $BUILT_BIN is missing"; return 1
    fi
    (cd "$REPO_ROOT" && cargo build --release -p neelima-native-host) || { fail 'cargo build failed'; return 1; }
    [ -f "$BUILT_BIN" ] || { fail "expected binary not produced at $BUILT_BIN"; return 1; }
    ok "built $BUILT_BIN ($(du -h "$BUILT_BIN" | cut -f1))"
    return 0
}

# ----------------------------------------------------------- install binary
install_binary() {
    step 'Installing host binary'
    if [ "$DOCTOR" = "1" ]; then
        [ -x "$INSTALLED_BIN" ] && ok "$INSTALLED_BIN already installed" \
            || warn "$INSTALLED_BIN not installed yet"
        return 0
    fi
    [ -f "$BUILT_BIN" ] || { fail "no binary at $BUILT_BIN"; return 1; }
    if [ "$SYSTEM_INSTALL" = "1" ] && [ "$(id -u)" -ne 0 ]; then
        warn '--system needs root; trying sudo for the copy'
        sudo install -m 755 "$BUILT_BIN" "$INSTALLED_BIN" || { fail 'sudo install failed'; return 1; }
    else
        mkdir -p "$BIN_DIR"
        install -m 755 "$BUILT_BIN" "$INSTALLED_BIN" || { fail "install to $INSTALLED_BIN failed"; return 1; }
        case ":$PATH:" in
            *":$BIN_DIR:"*) ;;
            *) warn "$BIN_DIR is not on PATH (only matters for manual CLI use)" ;;
        esac
    fi
    HASH=$(sha256_of "$INSTALLED_BIN")
    ok "installed $INSTALLED_BIN"
    ok "sha256 $HASH"
    return 0
}

# ------------------------------------------------- manifest + registration
register_host() {
    step 'Writing manifest and registering with browsers'
    if [ "$DOCTOR" = "1" ]; then
        for dir in "${TARGET_DIRS[@]}"; do
            [ -f "$dir/$HOST_NAME.json" ] && ok "registered: $dir/$HOST_NAME.json" \
                || warn "not registered: $dir/$HOST_NAME.json"
        done
        return 0
    fi
    ORIGIN="chrome-extension://$EXT_ID/"
    MANI_BODY=$(printf '{\n  "name": "%s",\n  "description": "Neelima Browser Bridge Native Messaging Host",\n  "path": "%s",\n  "type": "stdio",\n  "allowed_origins": ["%s"]\n}\n' \
        "$HOST_NAME" "$INSTALLED_BIN" "$ORIGIN")
    for dir in "${TARGET_DIRS[@]}"; do
        if ! mkdir -p "$dir" 2>/dev/null; then
            sudo mkdir -p "$dir" || { fail "cannot create $dir"; return 1; }
        fi
        if ! printf '%s' "$MANI_BODY" > "$dir/$HOST_NAME.json" 2>/dev/null; then
            printf '%s' "$MANI_BODY" | sudo tee "$dir/$HOST_NAME.json" >/dev/null \
                || { fail "cannot write $dir/$HOST_NAME.json"; return 1; }
            sudo chmod 644 "$dir/$HOST_NAME.json"
        fi
        ok "manifest written: $dir/$HOST_NAME.json"
    done
    ok "allowed origin: $ORIGIN (no wildcards)"
    return 0
}

# ------------------------------------------------------- enable app setting
enable_app_setting() {
    step 'Enabling browser_bridge_enabled in the app settings'
    if is_app_running; then
        warn 'Neelima is running - not editing settings.json (the app would overwrite it).'
        warn 'Open Neelima -> Settings -> toggle Browser Bridge on, then restart Neelima.'
        return 0
    fi
    if [ "$DOCTOR" = "1" ]; then
        if [ -f "$SETTINGS_PATH" ]; then
            grep -q '"browser_bridge_enabled"[[:space:]]*:[[:space:]]*true' "$SETTINGS_PATH" \
                && ok 'browser_bridge_enabled is true' \
                || warn 'browser_bridge_enabled is false (Doctor mode: leaving it)'
        else
            warn "no settings.json at $SETTINGS_PATH (app has never run)"
        fi
        return 0
    fi
    if [ ! -f "$SETTINGS_PATH" ]; then
        warn "no settings.json at $SETTINGS_PATH (app has never run)"
        mkdir -p "$CONFIG_DIR"
        printf '{"browser_bridge_enabled": true}\n' > "$SETTINGS_PATH"
        ok 'created settings.json with browser_bridge_enabled = true'
        return 0
    fi
    if grep -q '"browser_bridge_enabled"[[:space:]]*:[[:space:]]*true' "$SETTINGS_PATH"; then
        ok 'browser_bridge_enabled is already true'
        return 0
    fi
    if command -v python3 >/dev/null 2>&1; then
        python3 - "$SETTINGS_PATH" <<'PYEOF' || { fail 'failed to update settings.json'; return 1; }
import json, sys
p = sys.argv[1]
with open(p, 'r', encoding='utf-8') as f:
    data = json.load(f)
data['browser_bridge_enabled'] = True
with open(p, 'w', encoding='utf-8') as f:
    json.dump(data, f, indent=2)
print('settings updated')
PYEOF
        ok "browser_bridge_enabled -> true in $SETTINGS_PATH"
    else
        cp "$SETTINGS_PATH" "$SETTINGS_PATH.neelima-bak"
        if grep -q '"browser_bridge_enabled"' "$SETTINGS_PATH"; then
            sed -i.bak2 's/"browser_bridge_enabled"[[:space:]]*:[[:space:]]*false/"browser_bridge_enabled": true/' "$SETTINGS_PATH"
        else
            sed -i.bak2 's/^{/{\n  "browser_bridge_enabled": true,/' "$SETTINGS_PATH"
        fi
        rm -f "$SETTINGS_PATH.bak2"
        ok "browser_bridge_enabled -> true in $SETTINGS_PATH (backup: $SETTINGS_PATH.neelima-bak)"
    fi
    return 0
}

# --------------------------------------------------------------- smoke test
smoke_test() {
    step 'Smoke checks'
    if [ ${#EXT_ID} -eq 32 ] && printf '%s' "$EXT_ID" | grep -qE '^[a-p]{32}$'; then
        ok "extension ID $EXT_ID (32 chars, a-p alphabet)"
    else
        fail "derived extension ID looks wrong: '$EXT_ID'"
    fi
    if [ -x "$INSTALLED_BIN" ]; then
        # EOF on stdin: a healthy host exits 0 immediately.
        if command -v timeout >/dev/null 2>&1; then
            timeout 10 sh -c "printf '' | '$INSTALLED_BIN' >/dev/null 2>&1"
            RC=$?
        else
            printf '' | "$INSTALLED_BIN" >/dev/null 2>&1
            RC=$?
        fi
        [ $RC -eq 0 ] && ok 'host binary runs and exits cleanly on EOF' \
            || fail "host binary exited with code $RC"
    else
        warn 'host binary not installed yet (fine during --doctor before install)'
    fi
    MANI="$(ls -d "${TARGET_DIRS[@]}" 2>/dev/null | while read -r d; do [ -f "$d/$HOST_NAME.json" ] && echo "$d/$HOST_NAME.json"; done | head -1)"
    if [ -n "$MANI" ]; then
        MANI_NAME=$(json_field "$MANI" name)
        MANI_PATH=$(json_field "$MANI" path)
        [ "$MANI_NAME" = "$HOST_NAME" ] && ok 'manifest name is correct' || fail "manifest name is '$MANI_NAME'"
        [ "$MANI_PATH" = "$INSTALLED_BIN" ] && ok 'manifest points at the installed binary' \
            || fail "manifest path '$MANI_PATH' != installed binary '$INSTALLED_BIN'"
        grep -q "chrome-extension://$EXT_ID/" "$MANI" && ok 'manifest allowlists the derived extension ID (no wildcards)' \
            || fail 'manifest allowed_origins missing the derived extension ID'
        if command -v python3 >/dev/null 2>&1; then
            python3 -m json.tool "$MANI" >/dev/null 2>&1 && ok 'manifest is valid JSON' || fail 'manifest is not valid JSON'
        fi
    else
        warn 'no manifest found yet'
    fi
    SOCKET_PRIMARY="${XDG_DATA_HOME:-$HOME/.local/share}/$APP_IDENTIFIER/$PIPE_NAME"
    if [ "$OS" = "macos" ]; then SOCKET_PRIMARY="$HOME/Library/Application Support/$APP_IDENTIFIER/$PIPE_NAME"; fi
    if is_app_running; then
        if [ -S "$SOCKET_PRIMARY" ]; then
            ok "app socket is live: $SOCKET_PRIMARY (full loop should work)"
        else
            warn 'app running but socket not bound - restart Neelima after enabling the bridge setting'
        fi
    else
        warn 'Neelima not running - start it, then use the extension popup Check connection'
    fi
}

# ---------------------------------------------------------------- uninstall
uninstall_host() {
    step 'Unregistering'
    for dir in "${TARGET_DIRS[@]}"; do
        if [ -f "$dir/$HOST_NAME.json" ]; then
            rm -f "$dir/$HOST_NAME.json" && ok "removed $dir/$HOST_NAME.json"
        fi
    done
    if [ "$PURGE" = "1" ] && [ -f "$INSTALLED_BIN" ]; then
        rm -f "$INSTALLED_BIN" && ok "removed $INSTALLED_BIN"
    fi
    say 'Done. App settings and extension files were left untouched.'
}

# -------------------------------------------------------------------- main
[ "$UNINSTALL" = "1" ] && { uninstall_host; exit 0; }
preflight || exit 1

if [ -n "$EXT_ID" ]; then
    say "Using provided extension ID: $EXT_ID"
else
    derive_extension_id
    say "Derived extension ID from manifest key: $EXT_ID"
fi

if [ "$DOCTOR" = "1" ]; then
    say ''
    say 'Doctor mode: checking without changing anything'
    install_binary
    register_host
    enable_app_setting
    smoke_test
    say ''
    say 'Doctor complete.'
    [ $HAD_FAILURE -eq 0 ] && exit 0 || exit 1
fi

say ''
say 'Neelima Browser Bridge installer'
build_host       || exit 1
install_binary   || exit 1
register_host    || exit 1
enable_app_setting
smoke_test

printf '\n================ NEXT STEPS ================\n'
printf '1. Open chrome://extensions (or edge://extensions), enable Developer mode\n'
printf '2. Load unpacked -> select: %s/browser-extension\n' "$REPO_ROOT"
printf '3. If the card shows ID %s you are aligned; otherwise re-run with --extension-id <that id>\n' "$EXT_ID"
printf '4. Start Neelima (the bridge setting was flipped on for you)\n'
printf "5. Open the extension popup -> 'Check connection' (read-only bridge.status round trip)\n"
printf '=============================================\n'
if [ $HAD_FAILURE -ne 0 ]; then
    say 'Finished WITH WARNINGS/FAILURES - review the log above.'
    exit 1
fi
say 'Install complete.'
exit 0
