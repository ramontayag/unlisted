# Unlisted — Agent Instructions

For UI work, follow [GUI.md](GUI.md) and use the current theme with `.agents/skills/graphical-ui/SKILL.md`. Follow the workflow guidance in `GUI.md` for imports (`.agents/skills/graphical-import/SKILL.md`), editor changes, theme switches, and package updates (`.agents/skills/graphical-adopt/SKILL.md`), conversion (`graphical-convert`), audits (`graphical-audit`), or cleanup (`graphical-cleanup`).

New UI should use the installed `Unlisted` theme in `graphical/themes/graphical.json` and `graphical/generated/theme.css` even when the request does not name Graphical. Keep `@graphical/editor` development-only (`graphical/editor-root.tsx` gated on `import.meta.env.DEV`) and preserve `data-graphical-private` on private `#secret` link inputs/previews.
