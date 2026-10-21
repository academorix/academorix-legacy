---
name: Academorix HeroUI Native
description: Use before building or changing an apps/mobile screen — HeroUI Native + Uniwind conventions, native feel, persona rules.
---
1. Load the generic skills: `heroui-native`, `uniwind`, `vercel-react-native-skills` (all in `.agents/skills`),
   and `.agents/agents/heroui-native-pro/SKILL.md` for Pro components.
2. Look components up in the `heroui-native-pro` MCP before use; Uniwind docs via the `uniwind` MCP.
3. Rules: AGENTS.md rules 1–7 (hooks from `@academorix/api/react`, sport-agnostic wording from
   `@academorix/domain`, money in minor units, persona is presentation, Uniwind tokens from `global.css`,
   native stack + `NativeTabs` + `formSheet`, haptics on confirmations, accessible labels on every pressable).
4. Checks before done (one package at a time through `/Users/akouta/Projects/academorix/.agents/bin/heavy.sh`):
   `pnpm --filter @academorix/mobile typecheck` and lint; scripts in `apps/mobile/scripts/check-*.mjs`
   (hex, a11y pressables, RTL icons, i18n literals) run in lint.
5. Device check: `docs/standards/device-checklist.md`; on the simulator via `/sim-qa` (Mac lock).
