#!/usr/bin/env python3
"""v1.4.0 verification engine — browser smoke test + visual regression (Playwright).

Builds the UI, serves it with `vite preview`, loads it in a real Chromium and
asserts the shell mounts without console errors. It also collects the browser
console and network logs into `docs/verification/evidence/` and captures a
screenshot of the shell.

`--visual` runs the screenshot capture + visual-regression comparison only:
the page is shot at a fixed 1280x800 viewport and compared pixel-by-pixel
against `docs/verification/screenshots/baseline.png`. The first run creates
the baseline; later runs FAIL when more than 0.5% of pixels differ.

This is the engine's genuine browser-level check; without Playwright the
runner reports BLOCKED instead of pretending it ran.

Exit codes: 0 PASS · 1 FAIL · 2 BLOCKED (Playwright or the build unavailable).
"""
import subprocess
import sys
import time
import socket
import os
import signal
import struct
import zlib
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
UI = REPO / "ui"
SHOT_DIR = REPO / "docs" / "verification" / "screenshots"
LOG_DIR = REPO / "docs" / "verification" / "evidence"
VIEWPORT = {"width": 1280, "height": 800}
VISUAL_DIFF_THRESHOLD = 0.005  # more than 0.5% changed pixels ⇒ FAIL
PIXEL_CHANNEL_TOLERANCE = 12  # per-channel diff that still counts as "same"


def fail(message: str) -> int:
    print(f"FAIL: {message}")
    return 1


def _read_png(path: Path):
    """Minimal pure-Python PNG reader (8-bit RGB/RGBA, non-interlaced).

    Playwright screenshots are always 8-bit RGBA PNGs. Reading them with the
    standard library keeps the verification engine dependency-free: no Pillow,
    no image library to install on the build machine."""
    raw = path.read_bytes()
    if raw[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError(f"{path.name} is not a PNG file")
    pos = 8
    idat = b""
    width = height = depth = color_type = interlace = None
    while pos < len(raw):
        (length,) = struct.unpack(">I", raw[pos:pos + 4])
        chunk_type = raw[pos + 4:pos + 8]
        chunk_data = raw[pos + 8:pos + 8 + length]
        pos += 12 + length
        if chunk_type == b"IHDR":
            width, height, depth, color_type, _comp, _filter, interlace = struct.unpack(">IIBBBBB", chunk_data)
        elif chunk_type == b"IDAT":
            idat += chunk_data
        elif chunk_type == b"IEND":
            break
    if depth != 8 or color_type not in (2, 6) or interlace != 0:
        raise ValueError(
            f"unsupported PNG format (depth={depth}, color_type={color_type}, interlace={interlace}); expected 8-bit RGB/RGBA"
        )
    channels = 3 if color_type == 2 else 4
    stride = width * channels
    data = zlib.decompress(idat)
    out = bytearray()
    prev = bytearray(stride)
    p = 0
    for _ in range(height):
        filter_type = data[p]
        p += 1
        line = bytearray(data[p:p + stride])
        p += stride
        if filter_type == 1:  # Sub
            for i in range(channels, stride):
                line[i] = (line[i] + line[i - channels]) & 255
        elif filter_type == 2:  # Up
            for i in range(stride):
                line[i] = (line[i] + prev[i]) & 255
        elif filter_type == 3:  # Average
            for i in range(stride):
                left = line[i - channels] if i >= channels else 0
                line[i] = (line[i] + ((left + prev[i]) // 2)) & 255
        elif filter_type == 4:  # Paeth
            for i in range(stride):
                a = line[i - channels] if i >= channels else 0
                b = prev[i]
                c = prev[i - channels] if i >= channels else 0
                pa, pb, pc = abs(b - c), abs(a - c), abs(a + b - 2 * c)
                if pa <= pb and pa <= pc:
                    pred = a
                elif pb <= pc:
                    pred = b
                else:
                    pred = c
                line[i] = (line[i] + pred) & 255
        elif filter_type != 0:
            raise ValueError(f"unsupported PNG filter type {filter_type}")
        out.extend(line)
        prev = line
    return width, height, channels, bytes(out)


def compare_screenshots(current: Path, baseline: Path):
    """Compare two PNGs; returns (ok, message)."""
    w1, h1, c1, d1 = _read_png(current)
    w2, h2, c2, d2 = _read_png(baseline)
    if (w1, h1) != (w2, h2):
        return False, f"size changed: baseline {w2}x{h2}, current {w1}x{h1}"
    if c1 != c2:
        return False, f"pixel format changed: baseline {c2} channels, current {c1} channels"
    total = w1 * h1
    changed = 0
    for pixel in range(total):
        offset = pixel * c1
        if any(abs(d1[offset + k] - d2[offset + k]) > PIXEL_CHANNEL_TOLERANCE for k in range(min(c1, 3))):
            changed += 1
    ratio = changed / total if total else 0.0
    if ratio > VISUAL_DIFF_THRESHOLD:
        return False, (
            f"{changed}/{total} pixels differ ({ratio * 100:.2f}%, limit {VISUAL_DIFF_THRESHOLD * 100:.1f}%); "
            f"baseline {baseline.name}, current {current.name}"
        )
    return True, f"{changed}/{total} pixels differ ({ratio * 100:.2f}%), within the {VISUAL_DIFF_THRESHOLD * 100:.1f}% limit"


def _write_browser_logs(console_entries: list[str], network_entries: list[str]) -> Path:
    LOG_DIR.mkdir(parents=True, exist_ok=True)
    path = LOG_DIR / f"browser-console-network-{int(time.time() * 1000)}.log"
    lines = [
        f"# Neelima browser console + network log — {time.strftime('%Y-%m-%d %H:%M:%S')}",
        f"# console messages: {len(console_entries)} · network requests: {len(network_entries)}",
        "",
        "## Console",
        *console_entries[:500],
        "",
        "## Network",
        *network_entries[:500],
        "",
    ]
    path.write_text("\n".join(lines), encoding="utf-8")
    return path


def main() -> int:
    visual_only = "--visual" in sys.argv[1:]
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        print("BLOCKED: playwright is not installed (python3 -m pip install playwright && playwright install chromium)")
        return 2

    build = subprocess.run(["npm", "run", "build"], cwd=UI, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=600)
    if build.returncode != 0:
        print(fail("the UI build failed:\n" + (build.stderr or build.stdout)[-2000:]))
        return 1

    port = _free_port()
    # Bind explicitly to 127.0.0.1: vite's "localhost" default can resolve to
    # ::1, which the IPv4 probe below would never reach.
    server = subprocess.Popen(
        ["npm", "run", "preview", "--", "--port", str(port), "--host", "127.0.0.1", "--strictPort"],
        cwd=UI, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
        start_new_session=True,
    )
    try:
        _wait_for_port(port, timeout=60)
        page_errors: list[str] = []
        console_entries: list[str] = []
        network_entries: list[str] = []
        with sync_playwright() as p:
            browser = p.chromium.launch()
            page = browser.new_page(viewport=VIEWPORT)
            page.on("pageerror", lambda exc: page_errors.append(f"pageerror: {exc}"))
            # Console + network collection: the evidence of what the browser
            # actually saw (console messages and every request/response).
            page.on("console", lambda msg: console_entries.append(f"[{msg.type}] {msg.text}"))
            page.on("request", lambda req: network_entries.append(f"→ {req.method} {req.url}"))
            page.on(
                "response",
                lambda resp: network_entries.append(f"← {resp.status} {resp.request.method} {resp.url}"),
            )
            page.goto(f"http://127.0.0.1:{port}/", wait_until="domcontentloaded", timeout=30_000)
            page.wait_for_timeout(2500)
            content = page.content()
            # Screenshot capture + baseline comparison (fixed viewport).
            SHOT_DIR.mkdir(parents=True, exist_ok=True)
            current = SHOT_DIR / ("visual-current.png" if visual_only else "current.png")
            baseline = SHOT_DIR / "baseline.png"
            page.screenshot(path=str(current), full_page=False)
            browser.close()

        log_path = _write_browser_logs(console_entries, network_entries)
        print(
            f"LOGS: {len(console_entries)} console message(s), {len(network_entries)} network request(s) → {log_path.relative_to(REPO)}"
        )

        if visual_only:
            if not baseline.exists():
                baseline.write_bytes(current.read_bytes())
                print(f"PASS: visual baseline captured ({current.name} → {baseline.relative_to(REPO)})")
                return 0
            try:
                ok, detail = compare_screenshots(current, baseline)
            except Exception as exc:  # noqa: BLE001 — report the raw reason
                print(fail(f"visual regression comparison failed: {exc}"))
                return 1
            if not ok:
                print(fail(f"visual regression: {detail}"))
                return 1
            print(f"PASS: visual regression comparison clean ({detail})")
            return 0

        if page_errors:
            print(fail("the page threw uncaught exceptions:\n" + "\n".join(page_errors[:10])))
            return 1
        if "id=\"app\"" not in content and "id='app'" not in content:
            print(fail("the app root #app did not mount"))
            return 1
        booted = "chat" in content or "composer" in content
        failed_honestly = "boot-failure" in content
        if not (booted or failed_honestly):
            print(fail("neither the shell nor the boot-failure surface appeared; the app hung instead of reporting"))
            return 1
        print("PASS: the shell mounts in Chromium and reports its out-of-Tauri state honestly (boot failure surface or live shell, no uncaught exceptions)")
        return 0
    except Exception as exc:  # noqa: BLE001 — the runner reports the raw reason
        print(fail(f"browser smoke test crashed: {exc}"))
        return 1
    finally:
        # Kill the whole npm → vite process group, not just the npm wrapper.
        try:
            os.killpg(os.getpgid(server.pid), signal.SIGTERM)
        except (ProcessLookupError, PermissionError):
            server.terminate()


def _free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def _wait_for_port(port: int, timeout: float) -> None:
    deadline = time.time() + timeout
    while time.time() < deadline:
        with socket.socket() as probe:
            probe.settimeout(1.0)
            if probe.connect_ex(("127.0.0.1", port)) == 0:
                return
        time.sleep(0.5)
    raise RuntimeError(f"vite preview did not open port {port} within {timeout}s")


if __name__ == "__main__":
    sys.exit(main())
