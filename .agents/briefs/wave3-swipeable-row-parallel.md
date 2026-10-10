# Brief: wave3-swipeable-row-parallel

|             |                                                   |
| ----------- | ------------------------------------------------- |
| Agent       | `mobile-builder`                                  |
| Spec / task | Wave 3: Migrate SwipeableRow to heroui-native-pro (parallel with Wave 2) |
| Date        | 2026-10-08                                        |

## Goal

Replace all custom SwipeableRow implementations in mobile app with heroui-native-pro SwipeableRow component.

## Read first (absolute paths, in this order)

- /Users/akouta/Projects/academorix/AGENTS.md
- /Users/akouta/Projects/academorix/docs/briefs/051/3.2-heroui-swipeable-row.md
- https://heroui.pro/docs/components/swipeable-row (via heroui-native-pro skill)

## Files you may touch

- `apps/mobile/app/**/*.tsx` (screens using SwipeableRow)
- `apps/mobile/components/**/*.tsx` (custom SwipeableRow components to remove)

## Files you must not touch

- `package.json`, `pnpm-lock.yaml`, backend services, console app

## Steps

1. Load heroui-native-pro skill to get SwipeableRow API
2. Search for all SwipeableRow usage in mobile app: `grep -r "SwipeableRow" apps/mobile`
3. Replace each usage with heroui-native-pro SwipeableRow
4. Remove any custom SwipeableRow components
5. Update imports to use: `import { SwipeableRow } from "heroui-native-pro"`
6. Test visually - ensure props (leftActions, rightActions, onSwipe) work correctly

## Standards (copy; do not shorten)

Follow `AGENTS.md` rules: screens use hooks from `@academorix/api/react` only; wording from `sport(key)` / `terminology()`; money in integer minor units; writes through `use*` mutation hooks; Uniwind classes and theme tokens; no secrets in any file, test, log or comment; sentinel values `sentinel-<topic>-<hex>-never-printed`. Never run any git command that writes. Never read `.env*` or `.secrets*`. One pnpm command at a time.

## Verify (one at a time, all must exit 0)

- `pnpm --filter @academorix/mobile typecheck`
- No custom SwipeableRow files remain: `grep -r "components/SwipeableRow" apps/mobile` returns nothing
- All SwipeableRow imports use heroui-native-pro

## Report

Files changed, components removed, and verification results.
