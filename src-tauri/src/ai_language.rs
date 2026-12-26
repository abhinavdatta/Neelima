//! AI Language Instruction Layer — localization Phase 1.
//!
//! This subsystem is deliberately separate from the interface localization
//! engine (`ui/src/i18n`): it adapts the owner's language PREFERENCES into
//! provider-appropriate instructions that ride along in the app-owned
//! prompt region. It never overwrites a user-defined system instruction,
//! a skill, or the TASK text — it appends one self-contained block in the
//! region Neelima already owns (before the task separator in Coding Mode,
//! right after the tutor instruction in Study Mode).
//!
//! Three response modes (owner spec):
//! - `MatchMessage`: detect the language of the user's latest message and
//!   request the response in it. Detection is script-based; a Latin-script
//!   language (French, German, Spanish, ...) cannot be detected reliably,
//!   so those messages get NO instruction — the model's own mirroring
//!   behaviour is preserved exactly as it is today.
//! - `ApplicationLanguage`: always request responses in the application
//!   language.
//! - `Preferred`: always request responses in the separately chosen
//!   preferred language.
//!
//! Pure logic only — unit-tested here and re-verified through the standalone
//! mirror crate when the full Tauri lib cannot build in the sandbox.

use crate::settings::AiResponseMode;

/// The bundled locale tags with their English display names. A locale that
/// is not in this table still works as a response language — the tag itself
/// is used as the name.
pub const LANGUAGE_NAMES: &[(&str, &str)] = &[
    ("en-US", "English"),
    ("hi-IN", "Hindi"),
    ("es-ES", "Spanish"),
    ("fr-FR", "French"),
    ("de-DE", "German"),
    ("ja-JP", "Japanese"),
    ("zh-CN", "Chinese Simplified"),
    ("pt-BR", "Portuguese (Brazil)"),
    ("ru-RU", "Russian"),
    ("ar-SA", "Arabic"),
];

/// English display name for a locale tag; the tag itself when unknown.
pub fn display_name(tag: &str) -> &str {
    for (known, name) in LANGUAGE_NAMES {
        if *known == tag {
            return name;
        }
    }
    tag
}

/// Detect the response language of a message from its script. Latin-script
/// languages are deliberately NOT guessed — their words overlap too much to
/// detect reliably, and a wrong guess would force the wrong language on the
/// reply. Returns the bundled tag for the dominant script, or `None`.
pub fn detect_language(text: &str) -> Option<&'static str> {
    let mut devanagari = 0u32;
    let mut arabic = 0u32;
    let mut cyrillic = 0u32;
    let mut kana = 0u32;
    let mut han = 0u32;
    let mut hangul = 0u32;
    let mut hebrew = 0u32;
    let mut thai = 0u32;
    for character in text.chars() {
        let code = character as u32;
        match code {
            0x0900..=0x097F => devanagari += 1,
            0x0600..=0x06FF => arabic += 1,
            0x0400..=0x04FF => cyrillic += 1,
            // Hiragana + Katakana (Kana side of CJK)
            0x3040..=0x309F | 0x30A0..=0x30FF => kana += 1,
            // CJK Unified Ideographs (shared by Chinese and Japanese kanji)
            0x4E00..=0x9FFF | 0x3400..=0x4DBF => han += 1,
            0xAC00..=0xD7AF | 0x1100..=0x11FF => hangul += 1,
            0x0590..=0x05FF => hebrew += 1,
            0x0E00..=0x0E7F => thai += 1,
            _ => {}
        }
    }
    // Japanese wins over Chinese when kana is present — kanji alone cannot
    // distinguish the two scripts.
    let best = [
        (devanagari, "hi-IN"),
        (arabic, "ar-SA"),
        (cyrillic, "ru-RU"),
        (kana + han, "ja-JP"),
        (hangul, "ko-KR"),
        (hebrew, "he-IL"),
        (thai, "th-TH"),
    ]
    .into_iter()
    .filter(|(count, _)| *count >= 3)
    .max_by_key(|(count, _)| *count)
    .map(|(_, tag)| tag);
    match best {
        Some(tag) if tag == "ja-JP" && kana == 0 => Some("zh-CN"),
        other => other,
    }
}

/// Resolve the language a response should be requested in, or `None` when no
/// instruction should be emitted (Match Message with an undetectable script
/// keeps today's behaviour byte-for-byte).
pub fn response_language(
    mode: AiResponseMode,
    app_language: &str,
    preferred: &str,
    detected: Option<&str>,
) -> Option<String> {
    match mode {
        AiResponseMode::MatchMessage => detected.map(str::to_string),
        AiResponseMode::ApplicationLanguage => Some(app_language.to_string()),
        AiResponseMode::Preferred => Some(preferred.to_string()),
    }
}

/// The provider-agnostic instruction block appended to the app-owned prompt
/// region. Technical content is explicitly protected: code identifiers,
/// file paths, URLs, LaTeX, JSON and tool-call formats stay untouched.
pub fn instruction_text(tag: &str) -> String {
    let name = display_name(tag);
    format!(
        "LANGUAGE INSTRUCTION (from Neelima language settings): Respond naturally in {name} ({tag}). Preserve programming syntax exactly — do not translate code identifiers, keywords or symbols. Preserve file paths, URLs, LaTeX, JSON and structured output, and keep tool-call formats intact. Maintain technical accuracy.",
    )
}

/// The full block appended to a Coding Mode first message (`""` when no
/// instruction applies), placed BEFORE the task separator so it never
/// becomes part of the user's TASK text.
pub fn task_language_block(
    mode: AiResponseMode,
    app_language: &str,
    preferred: &str,
    latest_message: &str,
) -> String {
    task_language_block_with_override(mode, app_language, preferred, latest_message, None)
}

/// LOC-4: per-message override. `reply_override` carries an explicit user
/// request for THIS message ("reply in ..."); when it holds a valid BCP-47
/// tag it wins over all three preference modes, because an explicit user
/// request always takes precedence over defaults. An invalid or empty tag is
/// ignored (the saved preference applies) instead of silently changing
/// behaviour. The override is per message: it never writes settings.
pub fn task_language_block_with_override(
    mode: AiResponseMode,
    app_language: &str,
    preferred: &str,
    latest_message: &str,
    reply_override: Option<&str>,
) -> String {
    let override_tag = reply_override.filter(|tag| crate::settings::is_valid_locale_tag(tag));
    if let Some(tag) = override_tag {
        // Explicit user request: skip detection entirely and name the request
        // as user-driven so the provider treats it as authoritative.
        let name = display_name(tag);
        return format!(
            "\n\nLANGUAGE INSTRUCTION (explicit user request for this message): Respond naturally in {name} ({tag}) for this reply. Preserve programming syntax exactly — do not translate code identifiers, keywords or symbols. Preserve file paths, URLs, LaTeX, JSON and structured output, and keep tool-call formats intact.",
        );
    }
    match response_language(mode, app_language, preferred, detect_language(latest_message)) {
        Some(tag) => format!("\n\n{}", instruction_text(&tag)),
        None => String::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::{detect_language, display_name, instruction_text, response_language, task_language_block, task_language_block_with_override};
    use crate::settings::AiResponseMode;

    #[test]
    fn explicit_override_wins_over_every_mode() {
        // Match Message with an undetectable (Latin) message: without an
        // override no instruction is emitted; with one, it is.
        assert_eq!(task_language_block(AiResponseMode::MatchMessage, "en-US", "en-US", "Just prose"), "");
        let block = task_language_block_with_override(
            AiResponseMode::MatchMessage,
            "en-US",
            "en-US",
            "Just prose",
            Some("hi-IN"),
        );
        assert!(block.contains("explicit user request"), "override must be explicit");
        assert!(block.contains("Hindi (hi-IN)"));

        // Application Language: override must win over the app language.
        let block = task_language_block_with_override(
            AiResponseMode::ApplicationLanguage,
            "de-DE",
            "de-DE",
            "Just prose",
            Some("fr-FR"),
        );
        assert!(block.contains("French (fr-FR)"));
        assert!(!block.contains("German"));

        // Preferred: override must win over the preferred language.
        let block = task_language_block_with_override(
            AiResponseMode::Preferred,
            "en-US",
            "de-DE",
            "Just prose",
            Some("hi-IN"),
        );
        assert!(block.contains("Hindi (hi-IN)"));
        assert!(!block.contains("German"));
    }

    #[test]
    fn invalid_override_is_ignored() {
        for bad in ["", " ", "not a tag!", "e", "toolongtagname-x"] {
            let block = task_language_block_with_override(
                AiResponseMode::Preferred,
                "en-US",
                "de-DE",
                "Just prose",
                Some(bad),
            );
            assert!(
                block.contains("German (de-DE)"),
                "invalid override '{bad}' must fall back to the saved preference"
            );
            assert!(!block.contains("explicit user request"));
        }
    }

    #[test]
    fn no_override_matches_legacy_output() {
        for mode in [AiResponseMode::MatchMessage, AiResponseMode::ApplicationLanguage, AiResponseMode::Preferred] {
            assert_eq!(
                task_language_block(mode, "en-US", "de-DE", "यह हिंदी है"),
                task_language_block_with_override(mode, "en-US", "de-DE", "यह हिंदी है", None),
                "None override must be byte-identical for {mode:?}"
            );
        }
        // Detection is bypassed for an override: the script never matters.
        let block = task_language_block_with_override(
            AiResponseMode::MatchMessage,
            "en-US",
            "en-US",
            "This message is Latin script",
            Some("ko-KR"),
        );
        assert!(block.contains("Korean") || block.contains("ko-KR"), "override names the requested language");
    }

    #[test]
    fn every_bundled_language_name_is_unique() {
        let mut names: Vec<&str> = super::LANGUAGE_NAMES.iter().map(|(_, name)| *name).collect();
        names.sort();
        let len = names.len();
        names.dedup();
        assert_eq!(names.len(), len, "display names must be unique");
        assert_eq!(super::LANGUAGE_NAMES[0].0, "en-US", "English stays first and is the fallback");
    }

    #[test]
    fn unknown_tags_display_as_the_tag_itself() {
        assert_eq!(display_name("en-US"), "English");
        assert_eq!(display_name("ko-KR"), "ko-KR");
    }

    #[test]
    fn scripts_are_detected_from_their_unicode_ranges() {
        assert_eq!(detect_language("यह एक परीक्षण संदेश है और यह हिंदी में लिखा गया है"), Some("hi-IN"));
        assert_eq!(detect_language("Это тестовое сообщение на русском языке"), Some("ru-RU"));
        assert_eq!(detect_language("このメッセージは日本語で書かれています"), Some("ja-JP"));
        assert_eq!(detect_language("这是一条中文测试消息，用于检测脚本"), Some("zh-CN"));
        assert_eq!(detect_language("이것은 한국어 테스트 메시지입니다"), Some("ko-KR"));
        assert_eq!(detect_language("هذه رسالة اختبار باللغة العربية"), Some("ar-SA"));
    }

    #[test]
    fn latin_script_languages_are_not_guessed() {
        assert_eq!(detect_language("This is an ordinary English message."), None);
        assert_eq!(detect_language("Voici un message français tout à fait ordinaire."), None);
        assert_eq!(detect_language("Dies ist eine gewöhnliche deutsche Nachricht."), None);
        assert_eq!(detect_language(""), None);
    }

    #[test]
    fn match_message_only_instructs_when_a_script_is_detected() {
        let detected = detect_language("यह हिंदी में लिखा गया एक संदेश है");
        assert_eq!(
            response_language(AiResponseMode::MatchMessage, "en-US", "en-US", detected),
            Some("hi-IN".into())
        );
        assert_eq!(
            response_language(AiResponseMode::MatchMessage, "en-US", "en-US", None),
            None,
            "undetectable message keeps today's behaviour — no instruction"
        );
    }

    #[test]
    fn application_and_preferred_modes_always_instruct() {
        assert_eq!(
            response_language(AiResponseMode::ApplicationLanguage, "de-DE", "hi-IN", None),
            Some("de-DE".into())
        );
        assert_eq!(
            response_language(AiResponseMode::Preferred, "en-US", "ja-JP", None),
            Some("ja-JP".into())
        );
    }

    #[test]
    fn the_instruction_protects_technical_content() {
        let text = instruction_text("hi-IN");
        assert!(text.contains("Hindi"), "uses the display name");
        assert!(text.contains("hi-IN"), "keeps the explicit tag");
        assert!(text.contains("do not translate code identifiers"), "protects identifiers");
        assert!(text.contains("file paths, URLs, LaTeX, JSON"), "protects technical formats");
        assert!(text.contains("tool-call formats"), "protects tool calls");
    }

    #[test]
    fn the_task_block_is_empty_when_no_instruction_applies_and_prefixed_otherwise() {
        assert_eq!(
            task_language_block(AiResponseMode::MatchMessage, "en-US", "en-US", "plain English text"),
            "",
            "no instruction, no block — the first message stays byte-identical"
        );
        let block = task_language_block(AiResponseMode::Preferred, "en-US", "hi-IN", "plain English text");
        assert!(block.starts_with("\n\nLANGUAGE INSTRUCTION"), "block rides in the app-owned region");
        assert!(block.contains("Hindi (hi-IN)"));
    }
}
