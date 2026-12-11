// The managed agent skill names, in one place. The Design System install
// (`init` and `upgrade` in core.mjs) copies every name in
// `designSystemSkillNames` under `.agents/skills/`; `timds skills install`
// (skills-install.mjs) copies the system-independent set,
// `installableSkillNames`, into the folder a designer's agent works from. The
// video skill is installed only into a Design System, by `video init` and the
// managed boundary, so it is not in the installable set. The owner's agent
// skill, `operate-timds-agents`, is installed only by `skills install`: it is
// in no Design System set, so `init`, `upgrade`, the managed-file boundary and
// release metadata are unchanged by it. The same holds for
// `timds-publish-unattended`, the procedure for publishing a hosted system
// with nobody at the terminal. AGENTS.md names these lists; keep it accurate
// when one changes.

/** The four designer procedure skills. */
export const designerSkillNames = Object.freeze(["design-start", "design-media", "design-ship", "design-handoff"]);
/** Every skill a Design System repository carries under `.agents/skills/`. */
export const designSystemSkillNames = Object.freeze(["timds-edit-design-system", "timds-create-video", ...designerSkillNames]);
/** The owner's skill for a hosted system's agents; never part of a Design System repository. */
export const ownerSkillNames = Object.freeze(["operate-timds-agents"]);
/** The hosted procedures that stand beside a system's hosted skill; never part of a Design System repository. */
export const hostedProcedureSkillNames = Object.freeze(["timds-publish-unattended"]);
/** The skills `timds skills install` copies as they ship: the editing procedure, the designer set, the owner's agent skill and the hosted procedures. */
export const installableSkillNames = Object.freeze([...designSystemSkillNames.filter((name) => name !== "timds-create-video"), ...ownerSkillNames, ...hostedProcedureSkillNames]);
