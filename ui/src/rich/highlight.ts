/** Lightweight, dependency-free syntax highlighter for the Chat Rendering
 *  Engine's code blocks.
 *
 *  Design rules:
 *  - PURE text → tokens. No HTML, no dangerouslySetInnerHTML, no regex
 *    recursion. Unmatched input degrades to plain text, never throws.
 *  - Bounded: input is capped; the single-pass scanner is O(n).
 *  - Not a real parser: keywords/strings/comments/numbers/functions are
 *    enough for reading code in chat. Unsupported languages return plain
 *    tokens (the block still renders normally).
 */

export type HighlightTokenType = "kw" | "str" | "num" | "com" | "fn" | "punct" | "plain";
export interface HighlightToken { text: string; type: HighlightTokenType }

const MAX_HIGHLIGHT_CHARS = 100_000;

const KEYWORDS: Record<string, string[]> = {
  js: ["const", "let", "var", "function", "return", "if", "else", "for", "while", "do", "switch", "case", "break", "continue", "new", "class", "extends", "super", "this", "typeof", "instanceof", "try", "catch", "finally", "throw", "async", "await", "yield", "import", "export", "from", "default", "null", "undefined", "true", "false", "void", "delete", "in", "of", "static", "get", "set"],
  ts: ["const", "let", "var", "function", "return", "if", "else", "for", "while", "do", "switch", "case", "break", "continue", "new", "class", "extends", "implements", "interface", "type", "enum", "super", "this", "typeof", "instanceof", "try", "catch", "finally", "throw", "async", "await", "yield", "import", "export", "from", "default", "null", "undefined", "true", "false", "void", "readonly", "public", "private", "protected", "as", "is", "keyof", "infer", "satisfies", "never", "unknown", "any", "string", "number", "boolean", "in", "of", "static", "declare", "namespace"],
  rust: ["fn", "let", "mut", "const", "static", "if", "else", "match", "loop", "while", "for", "in", "break", "continue", "return", "struct", "enum", "impl", "trait", "pub", "use", "mod", "crate", "self", "Self", "super", "where", "async", "await", "move", "dyn", "ref", "as", "type", "unsafe", "true", "false", "Some", "None", "Ok", "Err"],
  python: ["def", "class", "return", "if", "elif", "else", "for", "while", "break", "continue", "import", "from", "as", "with", "try", "except", "finally", "raise", "lambda", "yield", "async", "await", "pass", "global", "nonlocal", "assert", "del", "in", "is", "not", "and", "or", "None", "True", "False", "self", "match", "case"],
  bash: ["if", "then", "else", "elif", "fi", "for", "while", "do", "done", "case", "esac", "function", "return", "export", "local", "set", "unset", "cd", "echo", "exit", "read", "shift", "trap", "source", "in"],
  css: ["important", "media", "supports", "keyframes", "import", "from", "to", "and", "not", "only", "root", "var"],
  sql: ["select", "from", "where", "join", "left", "right", "inner", "outer", "on", "group", "by", "order", "having", "limit", "offset", "insert", "into", "values", "update", "set", "delete", "create", "table", "index", "view", "drop", "alter", "add", "column", "primary", "key", "foreign", "references", "and", "or", "not", "null", "is", "in", "as", "distinct", "union", "all", "asc", "desc", "with", "case", "when", "then", "else", "end", "exists", "between"],
  json: ["true", "false", "null"],
  yaml: ["true", "false", "null", "yes", "no", "on", "off"],
};

const LANG_ALIASES: Record<string, keyof typeof KEYWORDS> = {
  javascript: "js", js: "js", jsx: "js", mjs: "js", cjs: "js", node: "js",
  typescript: "ts", ts: "ts", tsx: "ts",
  rust: "rust", rs: "rust",
  python: "python", py: "python", py3: "python",
  bash: "bash", sh: "bash", shell: "bash", zsh: "bash", console: "bash",
  css: "css", scss: "css", less: "css",
  sql: "sql",
  json: "json", json5: "json",
  yaml: "yaml", yml: "yaml",
};

/** Comments config per language family. */
const HASH_COMMENT = new Set(["python", "bash", "yaml"]);
const DASH_COMMENT = new Set(["sql"]);

export function isHighlightable(lang: string): boolean {
  const key = (lang || "").trim().toLowerCase();
  return Boolean(LANG_ALIASES[key]);
}

/** Tokenize `code` for the given fence language. Returns at least one token;
 *  the result is plain `text` when the language is unknown or the input is
 *  oversized. */
export function highlightCode(code: string, lang: string): HighlightToken[] {
  if (!code) return [];
  if (code.length > MAX_HIGHLIGHT_CHARS) return [{ text: code, type: "plain" }];
  const family = LANG_ALIASES[(lang || "").trim().toLowerCase()];
  if (!family) return [{ text: code, type: "plain" }];
  const keywords = new Set(KEYWORDS[family]);

  // One combined scanner: order matters (comments → strings → numbers →
  // identifiers → punctuation).
  const patterns: { type: HighlightTokenType; re: RegExp }[] = [];
  if (family === "js" || family === "ts" || family === "rust" || family === "css") {
    patterns.push({ type: "com", re: /^\/\/[^\n]*/ });
    patterns.push({ type: "com", re: /^\/\*[\s\S]*?(?:\*\/|$)/ });
  }
  if (HASH_COMMENT.has(family)) {
    patterns.push({ type: "com", re: /^#[^\n]*/ });
  }
  if (DASH_COMMENT.has(family)) {
    patterns.push({ type: "com", re: /^--[^\n]*/ });
  }
  if (family !== "json") {
    // Triple-quoted strings for Python first.
    if (family === "python") {
      patterns.push({ type: "str", re: /^"""[\s\S]*?(?:"""|$)/ });
      patterns.push({ type: "str", re: /^'''[\s\S]*?(?:'''|$)/ });
    }
    patterns.push({ type: "str", re: /^(?:"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?|`(?:\\.|[^`\\])*`?)/ });
  }
  patterns.push({ type: "num", re: /^0x[0-9a-fA-F]+|^\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/ });
  patterns.push({ type: "plain", re: /^[A-Za-z_$][A-Za-z0-9_$]*/ });
  patterns.push({ type: "punct", re: /^[^\sA-Za-z0-9_$]+/ });
  patterns.push({ type: "plain", re: /^\s+/ });

  const tokens: HighlightToken[] = [];
  let rest = code;
  let guard = 0;
  while (rest.length > 0 && guard < 400_000) {
    guard += 1;
    let matched = false;
    for (const pattern of patterns) {
      const match = pattern.re.exec(rest);
      if (match && match[0].length > 0) {
        pushToken(tokens, match[0], pattern.type, keywords, rest);
        rest = rest.slice(match[0].length);
        matched = true;
        break;
      }
    }
    if (!matched) {
      // Defensive: single-char fallback so the scanner can never spin.
      pushToken(tokens, rest[0], "plain", keywords, rest);
      rest = rest.slice(1);
    }
  }
  return tokens;
}

function pushToken(
  tokens: HighlightToken[],
  text: string,
  type: HighlightTokenType,
  keywords: Set<string>,
  rest: string,
) {
  const last = tokens[tokens.length - 1];
  if (type === "plain" && /^[A-Za-z_$]/.test(text)) {
    // Identifier: keyword, or a function call when '(' follows (allowing
    // whitespace between).
    const isKeyword = keywords.has(text);
    const callFollows = /^\s*\(/.test(rest.slice(text.length));
    const resolved: HighlightTokenType = isKeyword ? "kw" : callFollows ? "fn" : "plain";
    if (last && last.type === resolved && (resolved === "plain")) {
      last.text += text;
      return;
    }
    tokens.push({ text, type: resolved });
    return;
  }
  if (type === "plain" || type === "punct") {
    if (last && last.type === type) {
      last.text += text;
      return;
    }
  }
  tokens.push({ text, type });
}
