//! Resolve the current system wallpaper seed where the desktop exposes it.
//! The actual image is decoded locally and never leaves the machine.

use std::path::PathBuf;

#[cfg(target_os = "windows")]
fn current_wallpaper() -> Option<PathBuf> {
    use std::ffi::OsString;
    use std::os::windows::ffi::OsStringExt;
    use windows_sys::Win32::UI::WindowsAndMessaging::{SystemParametersInfoW, SPI_GETDESKWALLPAPER};

    let mut buffer = vec![0u16; 32_768];
    let ok = unsafe {
        SystemParametersInfoW(
            SPI_GETDESKWALLPAPER,
            buffer.len() as u32,
            buffer.as_mut_ptr().cast(),
            0,
        )
    };
    if ok == 0 {
        return None;
    }
    let end = buffer.iter().position(|value| *value == 0).unwrap_or(buffer.len());
    let path = OsString::from_wide(&buffer[..end]);
    let path = PathBuf::from(path);
    if !path.is_absolute() || path.to_string_lossy().starts_with(r"\\") {
        return None;
    }
    Some(path)
}

#[cfg(target_os = "linux")]
fn current_wallpaper() -> Option<PathBuf> {
    use std::process::Command;

    // GNOME exposes its selected image through a stable gsettings key. Other
    // desktop environments are intentionally left to the explicit image pick.
    let output = Command::new("gsettings")
        .args(["get", "org.gnome.desktop.background", "picture-uri"])
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let value = String::from_utf8(output.stdout).ok()?;
    let uri = value.trim().trim_matches('\'').trim_matches('"');
    url::Url::parse(uri).ok()?.to_file_path().ok()
}

#[cfg(not(any(target_os = "windows", target_os = "linux")))]
fn current_wallpaper() -> Option<PathBuf> {
    None
}

pub fn color() -> Option<String> {
    let path = current_wallpaper()?;
    let metadata = std::fs::metadata(&path).ok()?;
    if !metadata.is_file() || metadata.len() == 0 || metadata.len() > 64 * 1024 * 1024 {
        return None;
    }
    let mut reader = image::ImageReader::open(path).ok()?.with_guessed_format().ok()?;
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(16_384);
    limits.max_image_height = Some(16_384);
    limits.max_alloc = Some(256 * 1024 * 1024);
    reader.limits(limits);
    let pixels = reader.decode().ok()?.thumbnail(32, 32).to_rgba8();
    let (mut red, mut green, mut blue, mut count) = (0u64, 0u64, 0u64, 0u64);
    for pixel in pixels.pixels() {
        if pixel[3] < 80 {
            continue;
        }
        red += u64::from(pixel[0]);
        green += u64::from(pixel[1]);
        blue += u64::from(pixel[2]);
        count += 1;
    }
    if count == 0 {
        return None;
    }
    Some(format!("#{:02x}{:02x}{:02x}", red / count, green / count, blue / count))
}
