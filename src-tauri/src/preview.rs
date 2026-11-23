//! Bounded, offset-aware paged reader for the native file preview.
//!
//! The agent's `read_file` tool is written for tool output: it walks the file
//! from byte zero and reads one byte at a time. The preview used to pay that
//! cost on every page, so page N cost N pages of scanning — on a 64 MB file,
//! 4.5 s at line 500 000 and 12.4 s at line 1 000 000, both on the window
//! thread (`.tmp/diag-sync/sync-measurements-2.json`, `-3.json`). The offset
//! probe that decided `has_more` scanned the same prefix a second time.
//!
//! This reader keeps the preview's contract — a line window, the 300-line page,
//! the 30 KB body cap, the 128 KB per-line cap with its in-body marker, the
//! lossy-decoding note and `has_more` — but:
//!
//! * scans with `BufRead::read_until` instead of one `read` per byte;
//! * remembers the byte position where the last page for a file version ended
//!   and resumes there, so a page costs its own lines rather than the prefix;
//! * decides `has_more` from the same pass (one buffered peek) instead of a
//!   second offset read.
//!
//! The cursor is a cache, never a source of truth. It is used only when the
//! path, the file length and the modification time still match and the cached
//! line is at or before the requested offset; any miss scans from the start,
//! which is always correct.

use std::collections::HashMap;
use std::fs::File;
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::SystemTime;

/// One oversized line is cut here, matching the tool reader's limit.
const MAX_LINE_BYTES: usize = 128 * 1024;
/// How much of an oversized line the page keeps before its marker.
const TRUNCATED_LINE_HEAD: usize = 4096;
/// Small cache: a preview shows one file at a time, so this is generous.
const CURSOR_LIMIT: usize = 8;

#[derive(Clone, Copy)]
struct Cursor {
    len: u64,
    modified: Option<SystemTime>,
    /// Number of complete lines before `byte`.
    line: usize,
    /// Absolute byte position where `line` starts.
    byte: u64,
}

fn cursors() -> &'static Mutex<HashMap<PathBuf, Cursor>> {
    static CURSORS: OnceLock<Mutex<HashMap<PathBuf, Cursor>>> = OnceLock::new();
    CURSORS.get_or_init(|| Mutex::new(HashMap::new()))
}

/// A lock that survives a panicking reader thread: the cache is advisory, so a
/// poisoned lock is still safe to reuse.
fn with_cursors<T>(f: impl FnOnce(&mut HashMap<PathBuf, Cursor>) -> T) -> T {
    match cursors().lock() {
        Ok(mut map) => f(&mut map),
        Err(poisoned) => f(&mut poisoned.into_inner()),
    }
}

pub struct Page {
    /// Page body, already trimmed and carrying the reader's notes.
    pub content: String,
    pub lines_read: usize,
    pub has_more: bool,
}

/// Where a read may start, given a cached cursor and the requested offset.
fn resume_from(path: &Path, len: u64, modified: Option<SystemTime>, offset: usize) -> (usize, u64) {
    with_cursors(|map| {
        map.get(path)
            .filter(|cursor| {
                cursor.len == len
                    && cursor.modified == modified
                    && cursor.line <= offset
                    && cursor.byte <= len
            })
            .map(|cursor| (cursor.line, cursor.byte))
            .unwrap_or((0, 0))
    })
}

fn remember(path: &Path, len: u64, modified: Option<SystemTime>, line: usize, byte: u64) {
    with_cursors(|map| {
        if !map.contains_key(path) && map.len() >= CURSOR_LIMIT {
            map.clear();
        }
        map.insert(
            path.to_path_buf(),
            Cursor {
                len,
                modified,
                line,
                byte,
            },
        );
    });
}

/// Discard the rest of an over-long line. Returns the bytes consumed.
fn skip_to_newline(reader: &mut impl BufRead) -> std::io::Result<u64> {
    let mut skipped = 0u64;
    loop {
        let buffer = reader.fill_buf()?;
        if buffer.is_empty() {
            return Ok(skipped);
        }
        match buffer.iter().position(|&byte| byte == b'\n') {
            Some(position) => {
                reader.consume(position + 1);
                return Ok(skipped + (position + 1) as u64);
            }
            None => {
                let len = buffer.len();
                reader.consume(len);
                skipped += len as u64;
            }
        }
    }
}

fn cap_string(text: &str, cap: usize) -> (String, bool) {
    if text.len() <= cap {
        return (text.to_string(), false);
    }
    let mut end = cap;
    while end > 0 && !text.is_char_boundary(end) {
        end -= 1;
    }
    (text[..end].to_string(), true)
}

fn cap_note(cap: usize) -> String {
    format!("\n[output truncated at {cap} bytes — use offset/limit (read_file) or narrower patterns (grep/glob) to read more]")
}

/// Read one preview page starting at 0-based `offset`.
pub fn read_page(path: &Path, offset: usize, limit: usize, cap: usize) -> std::io::Result<Page> {
    let metadata = std::fs::metadata(path)?;
    let len = metadata.len();
    let modified = metadata.modified().ok();
    let mut file = File::open(path)?;

    let (start_line, start_byte) = resume_from(path, len, modified, offset);
    if start_byte > 0 {
        file.seek(SeekFrom::Start(start_byte))?;
    }
    let mut reader = BufReader::with_capacity(64 * 1024, file);

    // `line_no` is the number of complete lines before the current position;
    // `consumed` is how many bytes this call has read, so the cursor can be an
    // absolute position without seeking back to ask.
    let mut line_no = start_line;
    let mut consumed = 0u64;
    let mut content = String::new();
    let mut lines_read = 0usize;
    let mut lossy = false;
    let mut truncated_line = false;
    let mut capped = false;
    let mut hit_limit = false;
    let mut line: Vec<u8> = Vec::new();

    loop {
        line.clear();
        let read = reader
            .by_ref()
            .take(MAX_LINE_BYTES as u64)
            .read_until(b'\n', &mut line)?;
        if read == 0 {
            break;
        }
        consumed += read as u64;
        let ended = line.last() == Some(&b'\n');

        if line_no < offset {
            line_no += 1;
            if !ended {
                consumed += skip_to_newline(&mut reader)?;
            }
            continue;
        }

        if std::str::from_utf8(&line).is_err() {
            lossy = true;
        }
        if ended {
            content.push_str(&String::from_utf8_lossy(&line));
        } else {
            truncated_line = true;
            let head = line.len().min(TRUNCATED_LINE_HEAD);
            content.push_str(&String::from_utf8_lossy(&line[..head]));
            content.push_str("[line truncated at 131072 bytes]\n");
            consumed += skip_to_newline(&mut reader)?;
        }
        lines_read += 1;
        line_no += 1;
        if lines_read >= limit {
            hit_limit = true;
            break;
        }
        if content.len() > cap {
            capped = true;
            break;
        }
    }

    let has_more = if truncated_line || capped {
        true
    } else if hit_limit {
        // Same pass, one buffered peek: is there a line after this page?
        reader
            .fill_buf()
            .map(|buffer| !buffer.is_empty())
            .unwrap_or(true)
    } else {
        false
    };

    // Record where the next page starts, but only after a complete line: every
    // break above happens on a line boundary (a capped page keeps whole lines).
    if lines_read > 0 {
        remember(path, len, modified, line_no, start_byte + consumed);
    }

    let (body, was_capped) = cap_string(&content, cap);
    let mut out = body.trim_end().to_string();
    if lossy {
        out = format!(
            "[note: file is not valid UTF-8 (latin-1/cp1252?); non-ASCII bytes decoded lossily]\n{out}"
        );
    }
    if was_capped {
        out.push_str(&cap_note(cap));
    }

    Ok(Page {
        content: out,
        lines_read,
        has_more,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture(name: &str, body: &str) -> PathBuf {
        let path = std::env::temp_dir().join(format!(
            "neelima-preview-page-{name}-{}.txt",
            std::process::id()
        ));
        std::fs::write(&path, body).unwrap();
        path
    }

    fn numbered(count: usize) -> String {
        (0..count).map(|line| format!("line {line:05}\n")).collect()
    }

    #[test]
    fn a_page_is_a_line_window_with_a_true_has_more() {
        let path = fixture("window", &numbered(1000));
        let page = read_page(&path, 600, 300, 30 * 1024).unwrap();
        assert_eq!(page.lines_read, 300);
        assert!(page.content.starts_with("line 00600"));
        assert!(page.content.ends_with("line 00899"));
        assert!(page.has_more);
        let last = read_page(&path, 900, 300, 30 * 1024).unwrap();
        assert_eq!(last.lines_read, 100);
        assert!(!last.has_more);
        std::fs::remove_file(&path).ok();
    }

    #[test]
    fn a_later_page_resumes_from_the_previous_page() {
        let path = fixture("resume", &numbered(2000));
        let first = read_page(&path, 0, 300, 30 * 1024).unwrap();
        assert_eq!(first.lines_read, 300);
        let cursor = with_cursors(|map| map.get(&path).copied()).expect("cursor recorded");
        assert_eq!(cursor.line, 300, "the cursor starts at the next page");
        assert_eq!(cursor.byte, numbered(300).len() as u64);
        assert!(cursor.byte < std::fs::metadata(&path).unwrap().len());

        let second = read_page(&path, 300, 300, 30 * 1024).unwrap();
        assert!(second.content.starts_with("line 00300"));
        assert!(second.content.ends_with("line 00599"));
        std::fs::remove_file(&path).ok();
    }

    #[test]
    fn a_changed_file_invalidates_the_cursor() {
        let path = fixture("changed", &numbered(600));
        read_page(&path, 0, 300, 30 * 1024).unwrap();
        // Same path, different content and length: the cached byte position
        // would be wrong, so it must be ignored.
        std::fs::write(&path, numbered(900)).unwrap();
        let page = read_page(&path, 300, 300, 30 * 1024).unwrap();
        assert!(page.content.starts_with("line 00300"));
        std::fs::remove_file(&path).ok();
    }

    #[test]
    fn an_offset_past_the_end_returns_an_empty_page() {
        let path = fixture("past-eof", &numbered(10));
        let page = read_page(&path, 5000, 300, 30 * 1024).unwrap();
        assert_eq!(page.lines_read, 0);
        assert_eq!(page.content, "");
        assert!(!page.has_more);
        std::fs::remove_file(&path).ok();
    }

    #[test]
    fn an_oversized_line_is_cut_and_marked() {
        let path = fixture("huge-line", &"y".repeat(300 * 1024));
        let page = read_page(&path, 0, 300, 30 * 1024).unwrap();
        assert!(page.content.contains("line truncated at"));
        assert!(page.content.len() < 32 * 1024);
        assert!(page.has_more);
        // The next page starts after the line, at EOF.
        let next = read_page(&path, 1, 300, 30 * 1024).unwrap();
        assert_eq!(next.lines_read, 0);
        std::fs::remove_file(&path).ok();
    }

    #[test]
    fn the_cursor_cache_is_bounded() {
        with_cursors(|map| map.clear());
        for index in 0..(CURSOR_LIMIT + 4) {
            let path = fixture(&format!("bounded-{index}"), &numbered(4));
            read_page(&path, 0, 2, 30 * 1024).unwrap();
            assert!(
                with_cursors(|map| map.len()) <= CURSOR_LIMIT,
                "the cursor cache grew past its bound"
            );
            std::fs::remove_file(&path).ok();
        }
        with_cursors(|map| map.clear());
    }
}
