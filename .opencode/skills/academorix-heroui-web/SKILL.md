---
name: Academorix HeroUI (web)
description: Use before building or changing any apps/console or apps/landing screen with HeroUI v3 / HeroUI Pro — Academorix conventions on top of the generic heroui-react skill.
---
Academorix web UI = HeroUI v3 (`@heroui/react`) + HeroUI Pro (`@heroui-pro/react`), Tailwind v4, React 19.

1. Load the generic skills first: `heroui-react` (and `heroui-pro-design-taste` from
   `.agents/agents/heroui-pro-design-taste/SKILL.md`, `heroui-react-pro` from `.agents/agents/heroui-react-pro/SKILL.md`).
2. Look the component up in the `heroui-pro` MCP (`get_component_docs`) before using it. Never guess a
   compound structure.
3. House rules (read, don't copy): `docs/standards/ui.md`, `docs/standards/console-conventions.md`,
   `docs/standards/console-pr-checklist.md`, `docs/specs/051-console-canonical-ux-ia/design.md`.
4. Theme tokens only (no hex colours), light and dark,
   RTL via logical props, every string through `@academorix/i18n` (skill `academorix-i18n`).
5. Data only through `@academorix/api/react` hooks; writes through `use*` mutations (AGENTS.md rules 1, 4).
6. Review: `@platform-reviewer` before the PR is called done.
