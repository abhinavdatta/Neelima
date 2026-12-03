// Shared skill model. Skills come from two provenances now: GitHub imports
// (which keep an upstream and can be updated) and skills Neelima owns locally
// (edited in place, no upstream). The backend decides `origin`; these helpers
// only present it, so a manifest cannot become updatable from the UI.
export type SkillOrigin = "github" | "local" | "unknown";

export interface Skill {
  id: string;
  name: string;
  description: string;
  source_repo: string;
  branch: string;
  source_path: string;
  license: string;
  enabled: boolean;
  location: string;
  origin?: SkillOrigin;
  schema?: number;
  installed_at?: number | null;
  updated_at?: number | null;
  can_update?: boolean;
  update_blocked_reason?: string | null;
  modified_files: string[];
}

// Unknown is the safe default for anything a UI fixture or an older backend
// omits: never offer an update based on missing provenance.
export function skillOrigin(skill: Pick<Skill, "origin">): SkillOrigin {
  return skill.origin === "github" || skill.origin === "local" ? skill.origin : "unknown";
}

export function skillOriginLabel(origin: SkillOrigin): string {
  if (origin === "github") return "GitHub";
  if (origin === "local") return "Local";
  return "Unknown source";
}

export function skillLocationLabel(location: string): string {
  if (location === "app") return "app library";
  if (location === "workspace") return "workspace";
  return location;
}

// Both the server authority (`can_update` on the row) and the declared origin
// must agree before the UI offers a network update check.
export function skillCanCheckUpdate(skill: Skill): boolean {
  return skill.can_update === true && skillOrigin(skill) === "github";
}

/** Detaching is app-library only and GitHub only. Both installer surfaces use
 *  this one rule so the action cannot drift between them; Rust still re-checks
 *  the installed manifest and remains the authority. */
export function skillCanDetach(skill: Skill): boolean {
  return skill.location === "app" && skillOrigin(skill) === "github" && !!skill.id;
}

export const LOCAL_SKILL_LIMITS = {
  files: 50,
  skillMd: 48 * 1024,
  file: 256 * 1024,
  total: 512 * 1024,
} as const;

const LOCAL_TEXT_EXTENSIONS = ["md", "txt", "json", "yaml", "yml", "csv"];

export function localSkillFileAllowed(path: string): boolean {
  const ext = path.split(".").pop()?.toLowerCase();
  return !!ext && LOCAL_TEXT_EXTENSIONS.includes(ext);
}

function localPathProblem(path: string): string | null {
  if (!path || path.startsWith("/") || path.includes("\\") || path.includes(":")) {
    return "Use a relative path without ':' or '\\'.";
  }
  const parts = path.split("/");
  if (parts.some((part) => !part || part === "." || part === "..")) {
    return "Use a clean relative path.";
  }
  if (parts.some((part) => part.endsWith(".") || part.endsWith(" "))) {
    return "Path parts cannot end with a dot or space.";
  }
  if (parts.some((part) => /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(part))) {
    return "That name is reserved on Windows.";
  }
  return null;
}

/** Mirrors the Rust validator for early feedback. Rust remains the authority. */
export function localSkillProblem(files: Record<string, string>): string | null {
  const entries = Object.entries(files);
  if (!("SKILL.md" in files)) return "A local skill needs a SKILL.md file.";
  if (entries.length > LOCAL_SKILL_LIMITS.files) {
    return `A local skill can contain at most ${LOCAL_SKILL_LIMITS.files} files.`;
  }
  const seen = new Set<string>();
  let total = 0;
  for (const [path, content] of entries) {
    if (path === ".neelima-skill.json") return "That filename is reserved for Neelima's skill metadata.";
    const pathProblem = localPathProblem(path);
    if (pathProblem) return `${path}: ${pathProblem}`;
    if (!localSkillFileAllowed(path)) {
      return `${path}: only Markdown, text, JSON, YAML and CSV files can be authored.`;
    }
    const key = path.toLowerCase();
    if (seen.has(key)) return `${path}: paths must be unique regardless of letter case.`;
    seen.add(key);
    const cap = path === "SKILL.md" ? LOCAL_SKILL_LIMITS.skillMd : LOCAL_SKILL_LIMITS.file;
    const bytes = new TextEncoder().encode(content).length;
    if (bytes > cap) return `${path}: exceeds the ${Math.round(cap / 1024)} KiB limit.`;
    total += bytes;
    if (total > LOCAL_SKILL_LIMITS.total) return "A local skill can contain at most 512 KiB of text.";
  }
  if (!skillMarkdownName(files["SKILL.md"])) {
    return "SKILL.md needs a non-empty `name:` entry in its frontmatter.";
  }
  return null;
}

export function skillMarkdownName(markdown: string): string {
  const frontmatter = markdown.replace(/\r\n/g, "\n").match(/^---\n([\s\S]*?)\n---/);
  if (!frontmatter) return "";
  const line = frontmatter[1].split("\n").find((row) => row.trim().startsWith("name:"));
  return line ? line.slice(line.indexOf(":") + 1).trim().replace(/^["']|[\"']$/g, "") : "";
}

export function composeSkillMarkdown(name: string, description: string, body: string): string {
  const lead = body.replace(/^\s*\n/, "");
  return `---\nname: ${name.trim()}\ndescription: ${description.trim()}\n---\n\n${lead}`;
}

export function skillSourceLine(skill: Skill): string {
  const location = skillLocationLabel(skill.location);
  const license = skill.license || "unknown";
  const origin = skillOrigin(skill);
  if (origin === "github") {
    return `${skill.source_repo || "GitHub"} · ${skill.branch || "main"} · ${location} · license: ${license}`;
  }
  if (origin === "local") {
    return `Local skill · ${location} · license: ${license}`;
  }
  const recorded = skill.source_repo ? ` (recorded source: ${skill.source_repo})` : "";
  return `Source unknown${recorded} · ${location} · license: ${license}`;
}
