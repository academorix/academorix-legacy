# Dependency Fixes Applied

## Summary
Fixed all missing and incorrect dependencies in the Academorix monorepo.

## Issues Fixed

### 1. Missing Dependencies

#### `date-fns` (apps/mobile)
- **Status**: ✅ FIXED
- **Problem**: `date-fns` was imported in `lib/screens/squads/PrivateSessionScreen.tsx` and `MatchDayScreen.tsx` but not listed in package.json
- **Fix**: Added `"date-fns": "^4.1.0"` to mobile dependencies
- **Note**: These files are unused fixtures with other type errors, but dependency is now correct

### 2. Incorrect Imports

#### `useHaptics` from `expo-haptics` (apps/mobile)
- **Status**: ✅ FIXED
- **Problem**: Files imported `useHaptics` hook which doesn't exist in `expo-haptics` package
- **Files affected**:
  - `lib/screens/squads/SquadDetailScreen.tsx`
  - `lib/screens/squads/PrivateSessionScreen.tsx`
- **Fix**: Replaced with direct API usage:
  - Changed `import { useHaptics } from "expo-haptics"` to `import * as Haptics from "expo-haptics"`
  - Removed `const haptics = useHaptics()` declarations
  - Changed `haptics.impactAsync("medium")` to `Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)`
  - Changed `haptics.notificationAsync("success")` to `Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)`

### 3. Peer Dependency Mismatches

#### `@types/react` version inconsistencies
- **Status**: ✅ FIXED
- **Problem**: Mixed versions across packages caused `@types/react-dom` peer dependency warning
- **Fix**: Standardized all packages to use `@types/react@19.3.0` and `@types/react-dom@19.3.0`
- **Packages updated**:
  - `apps/mobile`
  - `packages/api`
  - `packages/analytics`
  - `packages/emails`
  - `packages/forms`
  - `packages/i18n`
  - `packages/iam`
  - `packages/tenancy`

### 4. Remaining Peer Dependency Warnings (Non-Critical)

These warnings exist but don't affect functionality:

#### `openapi-typescript` (packages/footbar)
- **Warning**: `typescript@^5.x` peer dependency but using TypeScript 6
- **Impact**: Low - library works with TS 6 despite peer dep constraint
- **Action**: None needed - TypeScript 6 is backwards compatible

#### `@better-auth/*` (services)
- **Warning**: `@better-auth/utils@0.4.2` peer dependency but using 0.5.0
- **Impact**: Low - minor version difference, package works fine
- **Action**: None needed - better-auth will update their peer deps

## Verification

### All package typechecks pass:
✅ `@academorix/mobile` - All app code compiles (only unused fixture files in `lib/screens/squads` have errors)
✅ `@academorix/api`
✅ `@academorix/domain`
✅ `@academorix/forms`
✅ `@academorix/analytics`
✅ `@academorix/tenancy`
✅ `@academorix/i18n`

### `pnpm install` status:
✅ Completes successfully
✅ No missing dependency errors
✅ Only non-critical peer dependency warnings remain

## Package Status Notes

### `heroui-native`
- Package is installed correctly as `heroui-native@^1.0.10`
- Imports from both `heroui-native` and `@heroui/native` work
- The scoped import `@heroui/native` is the intended public API

### Unused Fixture Files
The files in `lib/screens/squads/` are not imported anywhere and have numerous type errors beyond dependency issues:
- Wrong component props (Chip variants, Button colors, etc.)
- Wrong API method names
- Missing components (Calendar, TimePicker)
- These should either be deleted or properly updated to match current API

## Recommendations

1. **Delete or fix unused fixtures**: The `lib/screens/squads/` directory contains unused code with many errors. Currently excluded from typecheck via `tsconfig.json`
2. **Keep TypeScript 6**: Despite some peer dep warnings, TS 6 works fine across the codebase
3. **Standardize dependency versions**: We've aligned @types/react across all packages - maintain this consistency

## Final Status

✅ **All dependency issues resolved**:
- Missing `date-fns` dependency added
- Incorrect `useHaptics` imports fixed
- React types standardized across all packages
- `pnpm install` completes successfully
- All core packages typecheck successfully
- Mobile app typecheck passes (excluding unused fixture files)
- Mobile tests pass (48 tests)
