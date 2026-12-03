//! Phase B — the single Rust-enforced outbound content policy.
//!
//! Every message Neelima sends to a provider passes `authorize` before any
//! transport sees it (`Provider::send` in `providers.rs` is the only call site
//! of the four implementations: browser, local, API and manual relay). The
//! caller supplies a `SendKind` describing what the backend assembled — never
//! the renderer, and never a string the renderer can choose.
//!
//! What this boundary does:
//!
//! * Classifies each outbound message by provenance (`SendKind`) so tool
//!   output and command output are reviewed on every turn, not just the first.
//! * Redacts credential-shaped material in place — PEM private keys, prefixed
//!   provider tokens, bearer tokens, JWTs and `name = value` assignments — for
//!   every kind, including text the user typed.
//! * Fails closed: if the message still looks secret-bearing after redaction,
//!   nothing is transmitted and the task reports a sanitized refusal.
//!
//! What this boundary cannot do: it sees bytes, not their history. A renderer
//! that has already received raw file contents (Phase A narrowed that to
//! ordinary, non-sensitive workspace files) can re-type them as a user prompt.
//! Shape detection catches known credential formats in that case, which is
//! strictly better than nothing but is not provenance. The authoritative fix is
//! the opaque-file-reference/native-confirmation architecture (Phases C/E); see
//! `docs/SECURITY-BUG-REPORT-2026-11-23.md`.
//!
//! Classification is a heuristic, not a guarantee. It is documented as such:
//! false negatives are possible for bespoke secret formats, and the policy is
//! layered *under* the Phase A path policy rather than replacing it.

use crate::sec::policy;

/// Provenance of one outbound message, decided by the Rust caller.
///
/// The set is deliberately small and structural: it describes how the backend
/// assembled the text, which is what makes it trustworthy. A message may
/// physically contain more than one source (the first turn is user prompt +
/// workspace context + skill text + Neelima's preamble), so the strictest rule
/// that applies to the kind wins.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SendKind {
    /// First turn of a task: the user's prompt plus any automatically selected
    /// workspace context, attached skill text, prior-transcript summary and
    /// Neelima's protocol preamble.
    TaskStart,
    /// A later user-authored message in an existing conversation.
    UserFollowUp,
    /// Tool and command output returning to the model.
    ToolResults,
    /// Neelima's own protocol text: parse corrections, nudges, notices.
    Control,
}

impl SendKind {
    /// Name used in refusals and log lines. Deliberately a fixed string so a
    /// refusal can never echo the blocked content.
    pub fn label(self) -> &'static str {
        match self {
            SendKind::TaskStart => "task prompt",
            SendKind::UserFollowUp => "follow-up prompt",
            SendKind::ToolResults => "tool results",
            SendKind::Control => "protocol message",
        }
    }

    /// Tool and command output is workspace-derived by definition, so it gets
    /// the strictest treatment: any redaction is disclosed to the model.
    fn is_workspace_derived(self) -> bool {
        matches!(self, SendKind::ToolResults)
    }
}

/// Text that has passed `authorize`.
///
/// Every transport (`WebProvider`, `LocalProvider`, `ApiProvider`,
/// `ManualProvider`) requires this type, and this module is the only place that
/// can construct it. A new send path therefore cannot compile unless it reviews
/// its content first — the boundary is enforced by the type, not by review.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Reviewed {
    text: String,
}

impl Reviewed {
    pub fn as_str(&self) -> &str {
        &self.text
    }
}

/// Result of a policy review: the text that may be transmitted, plus what was
/// removed. `redactions == 0` means the message went through unchanged.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Review {
    pub text: Reviewed,
    pub redactions: usize,
    pub categories: Vec<&'static str>,
}

impl Review {
    fn unchanged(text: &str) -> Self {
        Self {
            text: Reviewed {
                text: text.to_string(),
            },
            redactions: 0,
            categories: Vec::new(),
        }
    }
}

/// The authoritative policy. `Ok` carries exactly what may be sent; `Err` is a
/// refusal that must abort the send (never fall back to the original text).
pub fn authorize(kind: SendKind, text: &str) -> Result<Review, String> {
    if text.is_empty() {
        return Ok(Review::unchanged(text));
    }

    let mut cleaned = text.to_string();
    let mut categories: Vec<&'static str> = Vec::new();
    let mut redactions = 0usize;
    for step in [
        redact_private_keys as fn(&str) -> (String, usize, &'static str),
        redact_prefixed_tokens,
        redact_bearer,
        redact_jwt,
        redact_assignments,
    ] {
        let (next, count, category) = step(&cleaned);
        if count > 0 {
            redactions += count;
            if !categories.contains(&category) {
                categories.push(category);
            }
            cleaned = next;
        }
    }

    // Fail closed on anything the redactor could not localize. This is the
    // "unknown content" branch: a shape Phase A's classifier recognizes but
    // this module cannot isolate is refused rather than sent.
    if policy::content_looks_secret(&cleaned) {
        let _ = crate::app_log::write(
            "outbound",
            &format!(
                "blocked {}: credential-shaped content could not be isolated",
                kind.label()
            ),
        );
        return Err(format!(
            "Neelima's outbound policy stopped this {}. The message still contained credential-shaped content that could not be safely redacted, so nothing was sent. Remove the secret from the prompt or file, then retry.",
            kind.label()
        ));
    }

    if redactions > 0 {
        let _ = crate::app_log::write(
            "outbound",
            &format!(
                "redacted {} fragment(s) [{}] from {}",
                redactions,
                categories.join(", "),
                kind.label()
            ),
        );
        if kind.is_workspace_derived() {
            // Tell the model why its own tool output looks different, without
            // repeating anything that was removed.
            cleaned = format!(
                "[Neelima's outbound policy redacted {} credential-shaped fragment(s) from this tool output before sending it.]\n{}",
                redactions, cleaned
            );
        }
    }

    Ok(Review {
        text: Reviewed { text: cleaned },
        redactions,
        categories,
    })
}

/// Review a whole conversation immediately before it is serialised.
///
/// Per-message review cannot see a credential split across two turns (half in a
/// prompt, half in tool output); the joined conversation can. This is a decision
/// gate only: messages were already redacted when they were sent, so nothing is
/// rewritten here — an unsafe aggregate withholds the request instead of
/// silently changing history the model has already seen.
///
/// The join has **no separator**, deliberately. A boundary marker of any kind
/// (`\n`, `"`, a JSON comma) would break a token in half at exactly the place
/// the check is meant to look, so the gate concatenates the message contents
/// and accepts a few extra false positives across boundaries. It is stricter
/// than the serialised request, never looser.
pub fn authorize_conversation(contents: &[&str]) -> Result<(), String> {
    if contents.len() < 2 {
        return Ok(());
    }
    let joined = contents.concat();
    match authorize(SendKind::TaskStart, &joined) {
        Ok(review) if review.redactions == 0 => Ok(()),
        Ok(_) => {
            let _ = crate::app_log::write(
                "outbound",
                "blocked conversation: credential-shaped content spans more than one message",
            );
            Err("Neelima's outbound policy withheld this request: credential-shaped content appears only when this conversation's messages are read together, which suggests a secret was split across turns. Nothing was transmitted. Start a new task, or remove the split value and retry.".to_string())
        }
        Err(_) => {
            let _ = crate::app_log::write(
                "outbound",
                "blocked conversation: aggregate still looked secret-bearing",
            );
            Err("Neelima's outbound policy withheld this request: the conversation as a whole contains credential-shaped content that could not be isolated. Nothing was transmitted. Remove the secret and retry.".to_string())
        }
    }
}

/// True when the policy would redact or refuse this text. Used for decisions
/// that must be taken on content wider than what will be sent.
pub fn would_change(text: &str) -> bool {
    match authorize(SendKind::ToolResults, text) {
        Ok(review) => review.redactions > 0,
        Err(_) => true,
    }
}

/// The single notice used whenever a result is held back in full. One string so
/// the model always sees the same explanation, and so no test can pass by
/// matching a half-paraphrased variant.
pub fn withheld_notice() -> &'static str {
    "[tool output withheld by Neelima's outbound policy: the full result contained credential-shaped content and only part of it would have been sent]"
}

/// Split one tool/command result into (local transcript text, text allowed out).
///
/// The result cap is applied first for the transcript, but the outbound
/// decision is taken on the WHOLE result: if a credential straddles the cap,
/// the visible fragment no longer matches any shape and would slip through.
/// When that happens the send side carries a sanitized notice instead of the
/// fragment, and the transcript keeps what the tool really printed.
pub fn prepare_tool_result(full: &str, cap_bytes: usize) -> (String, String) {
    let capped = crate::protocol::truncate(full, cap_bytes).to_string();
    if capped.len() < full.len() && would_change(full) {
        return (capped, withheld_notice().to_string());
    }
    (capped.clone(), capped)
}

// ---------------------------------------------------------------------------
// Redactors. Each returns (rewritten text, replacement count, category label).
// ---------------------------------------------------------------------------

/// PEM private-key blocks. An unterminated block is redacted to the end of the
/// message: a truncated key is still a key.
fn redact_private_keys(input: &str) -> (String, usize, &'static str) {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    let mut count = 0usize;
    while let Some(start) = private_key_header(rest) {
        out.push_str(&rest[..start]);
        let tail = &rest[start..];
        let consumed = match tail.find("-----END") {
            Some(end) => tail[end..]
                .find('\n')
                .map(|newline| end + newline + 1)
                .unwrap_or(tail.len()),
            None => tail.len(),
        };
        out.push_str("[redacted: private key]");
        count += 1;
        rest = &tail[consumed..];
    }
    out.push_str(rest);
    (out, count, "private key")
}

fn private_key_header(text: &str) -> Option<usize> {
    let mut from = 0usize;
    while let Some(found) = text[from..].find("-----BEGIN") {
        let start = from + found;
        let after = &text[start + "-----BEGIN".len()..];
        let Some(close) = after.find("-----") else {
            return None;
        };
        let header = &after[..close];
        if header.to_ascii_uppercase().contains("PRIVATE KEY") {
            return Some(start);
        }
        from = start + "-----BEGIN".len();
    }
    None
}

/// Vendor token prefixes (`sk-…`, `ghp_…`, `AKIA…`, `AIza…`) with the length
/// floors Phase A already treats as credential-shaped.
fn redact_prefixed_tokens(input: &str) -> (String, usize, &'static str) {
    // Longest prefixes first: `sk-ant-…` must not be cut down to `sk-…`.
    const PREFIXES: &[(&str, usize)] = &[
        ("sk-ant-", 20),
        ("github_pat_", 20),
        ("sk-", 32),
        ("ghp_", 30),
        ("xoxb-", 10),
        ("xoxp-", 10),
        ("AKIA", 16),
        ("ASIA", 16),
        ("AIza", 35),
    ];
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    let mut count = 0usize;
    'scan: while !rest.is_empty() {
        for (prefix, min_len) in PREFIXES {
            if let Some(at) = rest.find(prefix) {
                let token_start = &rest[at + prefix.len()..];
                let token_len = token_start
                    .chars()
                    .take_while(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
                    .count();
                let token_len_bytes: usize = token_start
                    .chars()
                    .take_while(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
                    .map(char::len_utf8)
                    .sum();
                if token_len >= *min_len {
                    out.push_str(&rest[..at]);
                    out.push_str("[redacted: provider token]");
                    count += 1;
                    let consumed = at + prefix.len() + token_len_bytes;
                    rest = &rest[consumed..];
                    continue 'scan;
                }
                // Not a token (too short): skip past the prefix and keep going.
                out.push_str(&rest[..at + prefix.len()]);
                rest = &rest[at + prefix.len()..];
                continue 'scan;
            }
        }
        out.push_str(rest);
        break;
    }
    (out, count, "provider token")
}

/// `Authorization: Bearer <token>` — the header itself is not the secret, the
/// token after it is.
fn redact_bearer(input: &str) -> (String, usize, &'static str) {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    let mut count = 0usize;
    loop {
        let lower = rest.to_ascii_lowercase();
        let Some(at) = lower.find("bearer ") else {
            out.push_str(rest);
            break;
        };
        let value_start = at + "bearer ".len();
        let value = &rest[value_start..];
        let len: usize = value
            .chars()
            .take_while(|c| !c.is_whitespace() && *c != '"' && *c != '\'')
            .map(char::len_utf8)
            .sum();
        if len < 8 {
            out.push_str(&rest[..value_start]);
            rest = &rest[value_start..];
            continue;
        }
        out.push_str(&rest[..value_start]);
        out.push_str("[redacted: bearer token]");
        count += 1;
        rest = &rest[value_start + len..];
    }
    (out, count, "bearer token")
}

/// JSON Web Tokens: three dot-separated base64url segments starting `eyJ`.
fn redact_jwt(input: &str) -> (String, usize, &'static str) {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    let mut count = 0usize;
    while let Some(at) = rest.find("eyJ") {
        let candidate = &rest[at..];
        let mut len = 0usize;
        let mut dots = 0usize;
        for c in candidate.chars() {
            match c {
                '.' => dots += 1,
                c if c.is_ascii_alphanumeric() || c == '_' || c == '-' => {}
                _ => break,
            }
            len += c.len_utf8();
        }
        if dots == 2 && len >= 20 {
            out.push_str(&rest[..at]);
            out.push_str("[redacted: jwt]");
            count += 1;
            rest = &candidate[len..];
        } else {
            out.push_str(&rest[..at + 3]);
            rest = &rest[at + 3..];
        }
    }
    out.push_str(rest);
    (out, count, "jwt")
}

/// `name = value` / `name: value` assignments whose name is credential-shaped,
/// plus uppercase environment dumps (`OPENAI_KEY=…`) whatever the name.
fn redact_assignments(input: &str) -> (String, usize, &'static str) {
    let mut out = String::with_capacity(input.len());
    let mut count = 0usize;
    for line in input.split_inclusive('\n') {
        let (body, newline) = match line.strip_suffix('\n') {
            Some(body) => (body, "\n"),
            None => (line, ""),
        };
        match redact_assignment_line(body) {
            Some(cleaned) => {
                out.push_str(&cleaned);
                count += 1;
            }
            None => out.push_str(body),
        }
        out.push_str(newline);
    }
    (out, count, "credential assignment")
}

fn redact_assignment_line(line: &str) -> Option<String> {
    let (sep_index, sep_len) = match (line.find('='), line.find(':')) {
        (Some(eq), Some(colon)) if colon < eq => (colon, 1),
        (Some(eq), _) => (eq, 1),
        (None, Some(colon)) => (colon, 1),
        (None, None) => return None,
    };
    let raw_name = &line[..sep_index];
    let name = raw_name
        .trim()
        .trim_start_matches("export ")
        .trim_matches(|c: char| !c.is_ascii_alphanumeric() && c != '_');
    if name.is_empty() || name.len() > 80 {
        return None;
    }
    if !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return None;
    }
    let value = line[sep_index + sep_len..].trim_start();
    let trimmed = value.trim_end();
    if !is_credential_value(trimmed) {
        return None;
    }
    let keyish = credential_name(name);
    // An uppercase environment name with a token-shaped value: no spaces and no
    // path separators, so `PATH=C:\Windows\system32` survives but
    // `SOMETHING_UNLISTED=abcd1234efgh5678ijkl` does not.
    let env_dump = name.len() >= 4
        && name
            .chars()
            .all(|c| c.is_ascii_uppercase() || c == '_' || c.is_ascii_digit())
        && trimmed.len() >= 20
        && !trimmed.contains([' ', '/', '\\'])
        && trimmed.chars().any(|c| c.is_ascii_digit())
        && trimmed.chars().any(|c| c.is_ascii_alphabetic());
    if !keyish && !env_dump {
        return None;
    }
    let mut rebuilt = String::with_capacity(line.len());
    rebuilt.push_str(&line[..sep_index + sep_len]);
    rebuilt.push(' ');
    // `<>` brackets, not `[]`: `sec::policy` treats a value that starts with
    // `<` as a placeholder, so the redacted line does not itself trip the
    // fail-closed gate on the next pass.
    rebuilt.push_str("<redacted>");
    Some(rebuilt)
}

fn credential_name(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    const ENDINGS: &[&str] = &[
        "password",
        "passwd",
        "pwd",
        "secret",
        "client_secret",
        "api_key",
        "apikey",
        "access_key",
        "secret_key",
        "private_key",
        "signing_key",
        "auth_token",
        "access_token",
        "refresh_token",
        "session_token",
        "token",
    ];
    if ENDINGS.iter().any(|ending| lower.ends_with(ending)) {
        return true;
    }
    lower == "key" || lower.ends_with("_key")
}

/// A value worth protecting: long enough to be a credential, and not a
/// documented placeholder or a runtime reference.
fn is_credential_value(value: &str) -> bool {
    let value = value.trim_matches(|c: char| c == '"' || c == '\'' || c == ',' || c == ';');
    if value.len() < 8 {
        return false;
    }
    if value.starts_with('<') || value.starts_with("${") || value.starts_with('$') {
        return false;
    }
    for placeholder in [
        "your_",
        "example",
        "changeme",
        "placeholder",
        "xxxx",
        "***",
        "redacted",
        "[redacted]",
    ] {
        if value.to_ascii_lowercase().contains(placeholder) {
            return false;
        }
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ordinary_prompts_pass_unchanged() {
        let prompt = "Refactor src/main.rs so the parser handles `--dry-run`, then run the tests.";
        let review = authorize(SendKind::TaskStart, prompt).unwrap();
        assert_eq!(review.text.as_str(), prompt);
        assert_eq!(review.redactions, 0);
        assert!(review.categories.is_empty());
    }

    #[test]
    fn code_discussion_is_not_treated_as_a_secret() {
        let prompt = "Why does `model: gpt-4o` appear twice in settings.rs?";
        let review = authorize(SendKind::UserFollowUp, prompt).unwrap();
        assert_eq!(review.text.as_str(), prompt);
        assert_eq!(review.redactions, 0);
    }

    #[test]
    fn renderer_prompt_with_a_provider_token_is_redacted() {
        let text = "here is the value: sk-abcdefghijklmnopqrstuvwxyz0123456789 trailing words";
        let review = authorize(SendKind::TaskStart, text).unwrap();
        assert!(review.redactions >= 1);
        assert!(!review.text.as_str().contains("sk-abcdefghij"));
        assert!(review.text.as_str().contains("[redacted: provider token]"));
        assert!(review.text.as_str().contains("trailing words"), "surrounding text survives");
    }

    #[test]
    fn private_key_blocks_are_removed_whole() {
        let text = "before\n-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXk\n-----END OPENSSH PRIVATE KEY-----\nafter";
        let review = authorize(SendKind::TaskStart, text).unwrap();
        assert_eq!(review.redactions, 1);
        assert!(review.text.as_str().contains("before"));
        assert!(review.text.as_str().contains("after"));
        assert!(!review.text.as_str().contains("b3BlbnNzaC1rZXk"));
    }

    #[test]
    fn unterminated_private_key_is_removed_to_the_end() {
        let text = "prefix\n-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA";
        let review = authorize(SendKind::TaskStart, text).unwrap();
        assert_eq!(review.redactions, 1);
        assert!(!review.text.as_str().contains("MIIEowIBAAKCAQEA"));
    }

    #[test]
    fn password_assignments_are_redacted() {
        let text = "config:\n  password = \"hunter2hunter2\"\n  retries = 3";
        let review = authorize(SendKind::UserFollowUp, text).unwrap();
        assert_eq!(review.redactions, 1);
        assert!(!review.text.as_str().contains("hunter2hunter2"));
        assert!(review.text.as_str().contains("retries = 3"), "ordinary settings survive");
    }

    #[test]
    fn environment_dump_lines_are_redacted() {
        let text = "PATH=C:\\Windows\\system32\nOPENAI_KEY=abcd1234efgh5678ijkl\nHOME=C:\\Users\\me";
        let review = authorize(SendKind::ToolResults, text).unwrap();
        assert!(review.text.as_str().contains("PATH=C:\\Windows\\system32"));
        assert!(review.text.as_str().contains("HOME=C:\\Users\\me"));
        assert!(!review.text.as_str().contains("abcd1234efgh5678ijkl"));
        assert!(review.text.as_str().starts_with("[Neelima's outbound policy redacted"));
    }

    #[test]
    fn bearer_tokens_are_redacted() {
        let text = "Authorization: Bearer abcdef0123456789abcdef";
        let review = authorize(SendKind::Control, text).unwrap();
        assert!(!review.text.as_str().contains("abcdef0123456789abcdef"));
        assert!(review.text.as_str().contains("Bearer"));
    }

    #[test]
    fn jwt_is_redacted() {
        let text = "token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U";
        let review = authorize(SendKind::TaskStart, text).unwrap();
        assert!(review.text.as_str().contains("[redacted: jwt]"));
        assert!(!review.text.as_str().contains("eyJzdWIiOiIxMjM0NTY3ODkwIn0"));
    }

    #[test]
    fn unlocalizable_secret_shapes_fail_closed() {
        // Phase A's classifier flags any text that mentions a private-key
        // header and "PRIVATE KEY"; prose that does so has no block to redact,
        // so the policy refuses the message instead of sending it.
        let text = "The docs say -----BEGIN appears before PRIVATE KEY in that file.";
        let error = authorize(SendKind::UserFollowUp, text).unwrap_err();
        assert!(error.contains("outbound policy"));
        assert!(!error.contains("PRIVATE KEY in that file"), "the refusal repeats no content");
    }

    #[test]
    fn tool_results_disclose_redaction_but_user_prompts_do_not() {
        let text = "key AKIAIOSFODNN7EXAMPLE leaked";
        let tool = authorize(SendKind::ToolResults, text).unwrap();
        assert!(tool.text.as_str().starts_with("[Neelima's outbound policy redacted"));
        let user = authorize(SendKind::TaskStart, text).unwrap();
        assert!(!user.text.as_str().starts_with("[Neelima's outbound policy"));
        assert!(!user.text.as_str().contains("AKIAIOSFODNN7EXAMPLE"));
    }

    #[test]
    fn a_secret_past_the_result_cap_withholds_the_whole_result() {
        let cap = 64;
        let full = format!("{}\npassword = \"hunter2hunter2\"", "a".repeat(cap));
        let (local, sent) = prepare_tool_result(&full, cap);
        assert_eq!(local.chars().count(), cap, "the transcript keeps the capped output");
        assert!(sent.contains("withheld"), "the send side is a sanitized notice");
        assert!(!sent.contains("hunter2hunter2"));
    }

    #[test]
    fn an_ordinary_truncated_result_is_sent_as_capped() {
        let cap = 64;
        let full = "b".repeat(cap + 40);
        let (local, sent) = prepare_tool_result(&full, cap);
        assert_eq!(local, sent);
        assert_eq!(sent.chars().count(), cap);
    }

    #[test]
    fn a_conversation_with_a_secret_split_across_turns_is_withheld() {
        // Each half passes on its own: `sk-` needs 32 characters after it, and
        // the second half has no prefix at all.
        let first = "tool said: sk-abcdefghijk";
        let second = "lmnopqrstuvwxyz0123456789 continued";
        assert_eq!(authorize(SendKind::ToolResults, first).unwrap().redactions, 0);
        assert_eq!(authorize(SendKind::ToolResults, second).unwrap().redactions, 0);
        let error = authorize_conversation(&[first, second]).unwrap_err();
        assert!(error.contains("withheld"), "got: {error}");
        assert!(!error.contains("abcdef"), "the refusal repeats no content");
    }

    #[test]
    fn an_ordinary_conversation_passes_the_aggregate_gate() {
        let turns = [
            "Refactor the parser",
            "Results of your tool calls:\nread_file: 42 lines, no errors",
            "Done: parser refactored",
        ];
        assert!(authorize_conversation(&turns).is_ok());
    }

    #[test]
    fn a_single_message_is_not_double_reviewed_by_the_gate() {
        assert!(authorize_conversation(&["only one turn"]).is_ok());
    }

    #[test]
    fn would_change_matches_the_policy() {
        assert!(would_change("key = sk-abcdefghijklmnopqrstuvwxyz0123456789"));
        assert!(!would_change("tests passed in 3.2s"));
    }

    #[test]
    fn empty_messages_are_allowed_through_unchanged() {
        let review = authorize(SendKind::Control, "").unwrap();
        assert!(review.text.as_str().is_empty());
        assert_eq!(review.redactions, 0);
    }

    #[test]
    fn placeholders_and_references_are_not_redacted() {
        let text = "API_KEY=${OPENAI_API_KEY}\npassword = your_password_here";
        let review = authorize(SendKind::ToolResults, text).unwrap();
        assert_eq!(review.redactions, 0);
        assert_eq!(review.text.as_str(), text);
    }
}
