# Repository rules

## Commit identity and attribution

- Every commit is authored and committed by
  `Abhinav Datta <abhi07janamaddi@gmail.com>`.
- Do not add assistant, tool or vendor attribution to a commit: no
  "generated with …" line, no `Co-Authored-By` trailer for an agent, bot or
  service, and no other name, handle, link or email address in the message.
- Do not name any other person, bot, service account or tool as author,
  committer, reviewer or co-author. Configure this repository with
  `user.name = Abhinav Datta` and `user.email = abhi07janamaddi@gmail.com`.
- History was rewritten on 2026-11-23 to strip such attribution from the two
  local checkpoint commits. Keep new commits clean and never reintroduce it.

## Audit, review and report documents

- Audit reports, security and privacy reviews, decision records and change logs
  attribute work only to the repository owner.
- Do not credit findings, reviews or generated text to an AI tool, vendor or any
  other identity, and do not add tool names, handles or addresses to them.

## Design system

- The design system lives in `docs/design-system/`; start with
  `docs/design-system/README.md`.
- Authority order: `DESIGN.md` → `COMPONENT_GUIDELINES.md` →
  `DESIGN_ENFORCEMENT.md` → feature docs (`ICONOGRAPHY_AND_ASSETS.md`,
  `RESPONSIVE_DESIGN.md`, `INSTALLER_DESIGN.md`, `INSTALLER_GUIDELINES.md`).
- Before any UI change, read `DESIGN.md` and `DESIGN_ENFORCEMENT.md`. Reuse the
  existing components, `--v-*` tokens, motion tokens and inline `Icon` component.
  Update the matching design document when a component, token, breakpoint or asset
  changes. Before any installer change, also read `INSTALLER_GUIDELINES.md` and
  `INSTALLER_DESIGN.md`.
- Windows installer Stage 5A (assets, dark Verde palette, template, legal links,
  shortcut options, uninstall wording) is implemented as of 2026-12-17; see
  `INSTALLER_DESIGN.md` and `INSTALLER_GUIDELINES.md`. Fully custom progress/step
  pages and changes to the app icon still need a reviewed design decision. Do not
  change NSIS configuration, templates, hooks, installer assets or the app icon
  beyond that approved scope.
