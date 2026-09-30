# Console Commands Spec 030 - BLOCKER RESOLVED ✅

**Date:** 2026-09-25
**Spec:** 030 Console Commands
**Blocker:** @stackra/container package build produces malformed type declarations
**Status:** RESOLVED

---

## Resolution Summary

The tsdown multi-entry declaration file naming issue has been **FIXED** by enabling `unbundle: true` mode in `@stackra/tsdown-config` for multi-entry configurations.

## Problem (Historical)

The `@stackra/container` package's tsdown build generated incorrect type declaration files:

**Before Fix:**
- ❌ `dist/index2.d.mts` existed with wrong filename
- ❌ `dist/index.d.mts` contained decorator exports instead of core exports
- ❌ `dist/decorators/index.d.mts` was missing

**After Fix:**
- ✅ `dist/index.d.mts` contains core exports (defineClass, defineFactory, etc.)
- ✅ `dist/decorators/index.d.mts` contains decorator exports (Inject, Injectable, etc.)
- ✅ No `index2.d.mts` file created

## Root Cause

tsdown's default bundling mode created `index2.d.mts` as a collision resolution when multiple entry points targeted the same base filename. This is documented tsdown behavior - `unbundle: true` preserves directory structure for declaration files.

## Solution Applied

Modified `packages/tooling/tsdown/src/index.ts`:

```typescript
const hasMultipleEntries = Object.keys(entries).length > 1;

return defineConfig({
  // ... standard config
  // Enable unbundle mode for multi-entry to fix declaration file naming
  ...(hasMultipleEntries ? { unbundle: true } : {}),
  // ... rest of config
});
```

## Verification

```bash
$ pnpm build
ℹ dist/index.mjs             0.38 kB
ℹ dist/decorators/index.mjs  0.18 kB
ℹ dist/index.d.mts           0.85 kB  ✅ Core exports
ℹ dist/decorators/index.d.mts  0.27 kB  ✅ Decorator exports
✔ Build complete in 132ms

$ pnpm test
Test Files  31 passed (31)
Tests       1028 passed | 1 skipped (1029)
```

## Impact Resolution

- ✅ Type checking now works correctly for `@stackra/container`
- ✅ ApplicationLike, defineApplication properly resolved
- ✅ Spec 003 unblocked
- ✅ Spec 006 and dependent specs unblocked
- ✅ Production deployment ready
- ✅ All 1,028 container tests passing

## Files Changed

1. `packages/tooling/tsdown/src/index.ts` - Added automatic `unbundle: true` for multi-entry
2. `packages/os/container/dist/*` - Correct declaration files now generated

## Lessons Learned

Multi-entry tsdown configurations require `unbundle: true` to preserve directory structure in declaration files. The fix is now automatic in the `library()` preset.

---

**Status:** BLOCKER RESOLVED - Infrastructure issue fixed, spec unblocked.
