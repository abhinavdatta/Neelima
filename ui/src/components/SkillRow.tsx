// One installed-skill row, shared by Settings → Skills and Marketplace.
// Provenance comes from the backend: local skills never offer an upstream
// update check, and unknown legacy manifests do not claim to be either.
import type { Skill } from "../skills";
import { skillCanCheckUpdate, skillOrigin, skillOriginLabel, skillSourceLine } from "../skills";

export interface SkillRowProps {
  skill: Skill;
  onToggle: (enabled: boolean) => void;
  onInspect: () => void;
  onCheckUpdate: () => void;
  onUninstall: () => void;
  onReveal?: () => void;
  /** Only app-library GitHub rows receive this; the parent owns eligibility. */
  onDetach?: () => void;
  /** A detach request is in flight for this row. */
  detaching?: boolean;
  /** Settings-only: local skills are editable in place. */
  onEdit?: () => void;
  /** Rendered inline under the row when the parent has read SKILL.md. */
  inspectedText?: string | null;
  busy?: boolean;
}

export function SkillRow(props: SkillRowProps) {
  const skill = props.skill;
  const origin = skillOrigin(skill);
  return (
    <div class={`installed-skill skill-origin-${origin}`}>
      <div class="installed-skill-info">
        <div class="installed-skill-title">
          <b>{skill.name}</b>
          {origin === "github" ? null : (
            <span class={`chip skill-origin-chip ${origin}`} title={skill.update_blocked_reason ?? undefined}>
              {skillOriginLabel(origin)}
            </span>
          )}
        </div>
        <span>{skill.description || "No description"}</span>
        <small>{skillSourceLine(skill)}</small>
        {skill.modified_files.length ? (
          <small class="modified-warning">Locally edited files preserved during updates: {skill.modified_files.join(", ")}</small>
        ) : null}
      </div>
      <div class="installed-skill-actions">
        <label>
          <input
            type="checkbox"
            checked={skill.enabled}
            disabled={props.busy}
            onChange={(e: any) => props.onToggle(e.currentTarget.checked)}
          />{" "}
          Enabled
        </label>
        {props.onEdit ? <button class="ghost" onClick={() => props.onEdit?.()}>Edit</button> : null}
        <button class="ghost" onClick={() => props.onInspect()}>Inspect</button>
        {skillCanCheckUpdate(skill) ? <button class="ghost" onClick={() => props.onCheckUpdate()}>Check update</button> : null}
        {props.onDetach ? (
          <button class="ghost" disabled={props.detaching} onClick={() => props.onDetach?.()}>
            {props.detaching ? "Detaching…" : "Detach"}
          </button>
        ) : null}
        {props.onReveal ? <button class="ghost" onClick={() => props.onReveal?.()}>Reveal</button> : null}
        <button class="ghost danger" onClick={() => props.onUninstall()}>Uninstall</button>
      </div>
      {props.inspectedText != null ? <div class="skill-inspect"><b>SKILL.md</b><pre>{props.inspectedText}</pre></div> : null}
    </div>
  );
}

export default SkillRow;
