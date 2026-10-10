# Brief: wave2-morph-button-parallel

|             |                                                   |
| ----------- | ------------------------------------------------- |
| Agent       | `mobile-builder`                                  |
| Spec / task | Wave 2: Migrate MorphButton to heroui-native-pro (parallel with Wave 3) |
| Date        | 2026-10-08                                        |

## Goal

Replace all custom MorphButton implementations in mobile app with heroui-native-pro MorphButton component.

## Read first (absolute paths, in this order)

- /Users/akouta/Projects/academorix/AGENTS.md
- /Users/akouta/Projects/academorix/docs/briefs/051/3.1-heroui-morph-button.md
- https://heroui.pro/docs/components/morph-button (via heroui-native-pro skill)

## Files you may touch

- `apps/mobile/app/**/*.tsx` (screens using MorphButton)
- `apps/mobile/components/**/*.tsx` (custom MorphButton components to remove)

## Files you must not touch

- `package.json`, `pnpm-lock.yaml`, backend services, console app

## Steps

1. Load heroui-native-pro skill to get MorphButton API
2. Search for all MorphButton usage in mobile app: `grep -r "MorphButton" apps/mobile`
3. Replace each usage with heroui-native-pro MorphButton
4. Remove any custom MorphButton components
5. Update imports to use: `import { MorphButton } from "heroui-native-pro"`
6. Test visually - ensure props (onMorph, morphProgress, variant) work correctly

## Standards (copy; do not shorten)

Follow `AGENTS.md` rules: screens use hooks from `@academorix/api/react` only; wording from `sport(key)` / `terminology()`; money in integer minor units; writes through `use*` mutation hooks; Uniwind classes and theme tokens; no secrets in any file, test, log or comment; sentinel values `sentinel-<topic>-<hex>-never-printed`. Never run any git command that writes. Never read `.env*` or `.secrets*`. One pnpm command at a time.

## Verify (one at a time, all must exit 0)

- `pnpm --filter @academorix/mobile typecheck`
- No custom MorphButton files remain: `grep -r "components/MorphButton" apps/mobile` returns nothing
- All MorphButton imports use heroui-native-pro

## Report

Files changed, components removed, and verification results.
