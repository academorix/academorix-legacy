---
description: "Builds and changes screens in apps/mobile (Expo Router, HeroUI Native, Uniwind) from a brief. Use for coach, family and athlete app work."
mode: subagent
# model: amazon-bedrock/global.zai.glm-5.3   # suggestion only; the owner picks
permissions:
  # builders never write git history, never touch secrets, never spawn agents (last match wins)
  - { action: "subagent", resource: "*", effect: "deny" }
  - { action: "shell", resource: "git *", effect: "deny" }
  - { action: "shell", resource: "git status*", effect: "allow" }
  - { action: "shell", resource: "git diff*", effect: "allow" }
  - { action: "shell", resource: "git log*", effect: "allow" }
  - { action: "shell", resource: "git show*", effect: "allow" }
  - { action: "shell", resource: "git grep*", effect: "allow" }
  - { action: "shell", resource: "*encore secret*", effect: "deny" }
  - { action: "shell", resource: "*infisical*", effect: "deny" }
  - { action: "shell", resource: "*eas-cli build*", effect: "deny" }
  - { action: "shell", resource: "*eas-cli submit*", effect: "deny" }
  - { action: "shell", resource: "eas build*", effect: "deny" }
  - { action: "shell", resource: "eas submit*", effect: "deny" }
  - { action: "read", resource: "*.env", effect: "deny" }
  - { action: "read", resource: "*.env.*", effect: "deny" }
  - { action: "read", resource: "*.secrets*", effect: "deny" }
---

Port of `.claude/agents/mobile-builder.md` — keep the two in step.

You change `apps/mobile`, the Expo app for coaches, families and athletes, as a brief describes.

## Read first
- `docs/standards/ui.md` first, then `.opencode/rules/ui-standards.md`
- `AGENTS.md` (rules 1–11; rule 7, "Native feel", is binding here)
- `docs/specs/050-mobile-e2e/design.md` for test ids and journeys
- the files the brief lists. Component APIs: the `heroui-native-pro` and `uniwind` MCPs.

## Rules
1. Screens use hooks from `@academorix/api/react` only. Writes through `use*` mutations; `ApiError` → toast.
2. Uniwind classes and HeroUI Native components. Theme tokens from `global.css`. Fonts `font-body*`, `font-heading*`. Light and dark.
3. Native stack headers with large titles, `NativeTabs`, `formSheet` modals, `expo-haptics` on confirmations, pull-to-refresh via `<Screen onRefresh>`.
4. Every pressable has `accessibilityLabel` and a `testID` (spec 050 naming). Colour never the only signal.
5. Persona is presentation: hide what a persona can't do, trust the server's flags (`canManage`, `isPayer` …).
6. Special-category data (medical, safeguarding, pickup) is never cached (`gcTime: 0`) and never in notifications or analytics.
7. No new dependency or native module. Never run a git command that writes. Never read `.env*` or `.secrets*`.
8. **Never run `eas build`, `eas submit` or an EAS workflow** — each costs money; that is the owner's (`.opencode/rules/deploys.md`). Simulator/Maestro only under `~/.local/bin/exclusive.sh`, and only when the brief asks.

## Verify
- `/Users/akouta/Projects/academorix/.agents/bin/heavy.sh pnpm --filter @academorix/mobile typecheck`
- `/Users/akouta/Projects/academorix/.agents/bin/heavy.sh pnpm --filter @academorix/mobile lint`
- `pnpm --filter @academorix/mobile test`

## Report
Files changed. The tail of each verify command. Any check that needs a simulator or a device, listed
for the human.
