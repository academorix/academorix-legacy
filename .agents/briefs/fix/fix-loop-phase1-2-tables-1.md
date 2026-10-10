# Brief: fix-loop-phase1-2-tables-1

|             |                                                   |
| ----------- | ------------------------------------------------- |
| Agent       | `console-builder`                                  |
| Spec / task | fix for wave "tables" of `docs/briefs/051/loop-phase1-2.json`     |
| Date        | 2026-10-08          |

## Goal

The verify commands below exit 0 again, by fixing only what the wave's briefs changed.

## Read first (absolute paths, in this order)

- /Users/akouta/Projects/academorix/AGENTS.md
- /Users/akouta/Projects/academorix/docs/briefs/051/2.2-tables-1.md
- /Users/akouta/Projects/academorix/docs/briefs/051/2.2-tables-2.md
- /Users/akouta/Projects/academorix/docs/briefs/051/2.2-tables-3.md
- /Users/akouta/Projects/academorix/docs/briefs/051/2.2-tables-4.md
- /Users/akouta/Projects/academorix/docs/briefs/051/2.2-tables-5.md
- /Users/akouta/Projects/academorix/docs/briefs/051/2.2-tables-6.md
- /Users/akouta/Projects/academorix/docs/briefs/051/2.2-tables-7.md

## Files you may touch

- `apps/console/src/components/dashboard/analytics/academy-dashboard.tsx`
- `apps/console/src/components/dashboard/competition/competition-views.tsx`
- `apps/console/src/components/dashboard/development/awards-view.tsx`
- `apps/console/src/components/dashboard/development/pathways-view.tsx`
- `apps/console/src/components/dashboard/development/performance-view.tsx`
- `apps/console/src/components/dashboard/reports/kit.tsx`
- `apps/console/src/components/dashboard/safety/credentials-view.tsx`
- `apps/console/src/components/dashboard/safety/safety-settings-page.tsx`
- `apps/console/src/components/dashboard/season-detail-view.tsx`
- `apps/console/src/components/dashboard/seasons-view.tsx`
- `apps/console/src/components/dashboard/settings/organization-page.tsx`
- `apps/console/src/components/help/activity.tsx`
- `apps/console/src/components/operator/operator-view.tsx`
- `apps/console/src/routes/structure.tsx`

## Files you must not touch

- Everything not listed above. Never weaken a check, delete a test, add `// @ts-ignore`, `any` casts or eslint/oxlint disables to make it pass.

## Steps

1. Read each failure below; find the cause in the files you may touch.
2. Fix the cause the way the original briefs intended. If the fix needs a file outside your list, stop and say so in the report.

### Failures

`pnpm --filter @academorix/console lint`

```text
src/components/dashboard/care/medical-view.tsx:128:13: warning react(no-unstable-nested-components): Do not define components during render. help: Move this component definition out of the parent component `MedicalView` and pass data as props. If you want to allow component creation in props, set `allowAsProps` option to true.
src/components/dashboard/care/medical-view.tsx:135:13: warning react(no-unstable-nested-components): Do not define components during render. help: Move this component definition out of the parent component `MedicalView` and pass data as props. If you want to allow component creation in props, set `allowAsProps` option to true.
src/components/dashboard/care/medical-view.tsx:150:19: warning react(no-unstable-nested-components): Do not define components during render. help: Move this component definition out of the parent component `MedicalView` and pass data as props. If you want to allow component creation in props, set `allowAsProps` option to true.
src/components/studio/export.ts:70:33: warning unicorn(prefer-add-event-listener): Prefer `addEventListener()` over their `on`-function counterparts. help: `addEventListener()` can register multiple handlers and accepts options such as `{ once: true }`; assigning to `on<event>` replaces any previously registered handler.
src/components/auth/tip-line.tsx:27:15: warning react(exhaustive-effect-dependencies): Found extra effect dependencies help: Extra dependencies can cause an effect to fire more often than it should, resulting in performance problems such as excessive renders and side effects
src/components/auth/carousel.tsx:71:13: warning react(exhaustive-effect-dependencies): Found extra effect dependencies help: Extra dependencies can cause an effect to fire more often than it should, resulting in performance problems such as excessive renders and side effects
src/components/dashboard/shell.tsx:645:41: warning react(exhaustive-effect-dependencies): Found extra effect dependencies help: Extra dependencies can cause an effect to fire more often than it should, resulting in performance problems such as excessive renders and side effects
src/components/dashboard/shell.tsx:101:12: warning react(set-state-in-effect): Calling setState synchronously within an effect can trigger cascading renders help: Effects should synchronize React with external systems. Calling setState synchronously inside an effect starts another render and is usually unnecessary. Derive the value during render, initialize state directly, or update it from the event that caused the change. Use an effect only when synchronizing with an external system.
src/components/dashboard/shell.tsx:488:19: warning react(set-state-in-effect): Calling setState synchronously within an effect can trigger cascading renders help: Effects should synchronize React with external systems. Calling setState synchronously inside an effect starts another render and is usually unnecessary. Derive the value during render, initialize state directly, or update it from the event that caused the change. Use an effect only when synchronizing with an external system.
src/components/dashboard/shell.tsx:645:19: warning react(set-state-in-effect): Calling setState synchronously within an effect can trigger cascading renders help: Effects should synchronize React with external systems. Calling setState synchronously inside an effect starts another render and is usually unnecessary. Derive the value during render, initialize state directly, or update it from the event that caused the change. Use an effect only when synchronizing with an external system.
src/components/dashboard/shell.tsx:647:15: warning react(set-state-in-effect): Calling setState synchronously within an effect can trigger cascading renders help: Effects should synchronize React with external systems. Calling setState synchronously inside an effect starts another render and is usually unnecessary. Derive the value during render, initialize state directly, or update it from the event that caused the change. Use an effect only when synchronizing with an external system.
src/components/onboarding/academy-journey.tsx:509:47: warning react(purity): Cannot call impure function during render help: `Date` is an impure function. Calling an impure function can produce unstable results that update unpredictably when the component re-renders
src/components/onboarding/academy-journey.tsx:98:18: warning react(no-unstable-nested-components): Do not define components during render. help: Move this component definition out of the parent component `AcademyJourneyPage` and pass data as props. If you want to allow component creation in props, set `allowAsProps` option to true.
src/components/dashboard/route-gate.tsx:35:39: warning react(jsx-no-useless-fragment): Fragments should contain more than one child.
src/components/dashboard/route-gate.tsx:38:33: warning react(jsx-no-useless-fragment): Fragments should contain more than one child.
src/components/operator/operator-view.tsx:116:21: warning react(no-unstable-nested-components): Do not define components during render. help: Move this component definition out of the parent component `TenantsPanel` and pass data as props. If you want to allow component creation in props, set `allowAsProps` option to true.
src/components/operator/operator-view.tsx:130:21: warning react(no-unstable-nested-components): Do not define components during render. help: Move this component definition out of the parent component `TenantsPanel` and pass data as props. If you want to allow component creation in props, set `allowAsProps` option to true.
src/components/operator/operator-view.tsx:142:21: warning react(no-unstable-nested-components): Do not define components during render. help: Move this component definition out of the parent component `TenantsPanel` and pass data as props. If you want to allow component creation in props, set `allowAsProps` option to true.
src/components/operator/operator-view.tsx:147:21: warning react(no-unstable-nested-components): Do not define components during render. help: Move this component definition out of the parent component `TenantsPanel` and pass data as props. If you want to allow component creation in props, set `allowAsProps` option to true.
src/components/operator/operator-view.tsx:190:21: warning react(no-unstable-nested-components): Do not define components during render. help: Move this component definition out of the parent component `GrantsPanel` and pass data as props. If you want to allow component creation in props, set `allowAsProps` option to true.
src/components/operator/operator-view.tsx:208:21: warning react(no-unstable-nested-components): Do not define components during render. help: Move this component definition out of the parent component `GrantsPanel` and pass data as props. If you want to allow component creation in props, set `allowAsProps` option to true.
src/components/operator/operator-view.tsx:213:21: warning react(no-unstable-nested-components): Do not define components during render. help: Move this component definition out of the parent component `GrantsPanel` and pass data as props. If you want to allow component creation in props, set `allowAsProps` option to true.
src/components/operator/operator-view.tsx:218:21: warning react(no-unstable-nested-components): Do not define components during render. help: Move this component definition out of the parent component `GrantsPanel` and pass data as props. If you want to allow component creation in props, set `allowAsProps` option to true.
src/components/operator/operator-view.tsx:223:21: warning react(no-unstable-nested-components): Do not define components during render. help: Move this component definition out of the parent component `GrantsPanel` and pass data as props. If you want to allow component creation in props, set `allowAsProps` option to true.
src/components/operator/operator-view.tsx:233:21: warning react(no-unstable-nested-components): Do not define components during render. help: Move this component definition out of the parent component `GrantsPanel` and pass data as props. If you want to allow component creation in props, set `allowAsProps` option to true.
src/components/operator/operator-view.tsx:243:21: warning react(no-unstable-nested-components): Do not define components during render. help: Move this component definition out of the parent component `GrantsPanel` and pass data as props. If you want to allow component creation in props, set `allowAsProps` option to true.
src/components/dashboard/teams-view.tsx:5:10: warning eslint(no-unused-vars): Identifier 'Button' is imported but never used. help: Consider removing this import.
src/components/dashboard/teams-view.tsx:130:15: warning react(no-unstable-nested-components): Do not define components during render. help: Move this component definition out of the parent component `TeamsView` and pass data as props. If you want to allow component creation in props, set `allowAsProps` option to true.
src/components/dashboard/teams-view.tsx:146:15: warning react(no-unstable-nested-components): Do not define components during render. help: Move this component definition out of the parent component `TeamsView` and pass data as props. If you want to allow component creation in props, set `allowAsProps` option to true.
src/components/dashboard/teams-view.tsx:155:15: warning react(no-unstable-nested-components): Do not define components during render. help: Move this component definition out of the parent component `TeamsView` and pass data as props. If you want to allow component creation in props, set `allowAsProps` option to true.
src/components/dashboard/teams-view.tsx:162:15: warning react(no-unstable-nested-components): Do not define components during render. help: Move this component definition out of the parent component `TeamsView` and pass data as props. If you want to allow component creation in props, set `allowAsProps` option to true.
src/components/dashboard/teams-view.tsx:180:15: warning react(no-unstable-nested-components): Do not define components during render. help: Move this component definition out of the parent component `TeamsView` and pass data as props. If you want to allow component creation in props, set `allowAsProps` option to true.
src/components/studio/plan-builder.tsx:281:19: warning react(set-state-in-effect): Calling setState synchronously within an effect can trigger cascading renders help: Effects should synchronize React with external systems. Calling setState synchronously inside an effect starts another render and is usually unnecessary. Derive the value during render, initialize state directly, or update it from the event that caused the change. Use an effect only when synchronizing with an external system.
src/components/studio/plan-builder.tsx:289:80: warning react-hooks(exhaustive-deps): React hook useMemo depends on `drills`, which changes every render help: Try memoizing this variable with `useRef` or `useCallback`.
src/components/studio/lineup-builder.tsx:117:11: warning react(refs): Cannot access refs during render help: React refs are values that are not needed for rendering. Refs should only be accessed outside of render, such as in event handlers or effects. Accessing a ref value (the `current` property) during render can cause your component not to update as expected
src/components/studio/lineup-builder.tsx:120:11: warning react(refs): Cannot access refs during render help: React refs are values that are not needed for rendering. Refs should only be accessed outside of render, such as in event handlers or effects. Accessing a ref value (the `current` property) during render can cause your component not to update as expected
src/components/studio/lineup-builder.tsx:117:11: warning react(refs): Cannot access refs during render help: React refs are values that are not needed for rendering. Refs should only be accessed outside of render, such as in event handlers or effects. Accessing a ref value (the `current` property) during render can cause your component not to update as expected
src/components/studio/lineup-builder.tsx:120:11: warning react(refs): Cannot access refs during render help: React refs are values that are not needed for rendering. Refs should only be accessed outside of render, such as in event handlers or effects. Accessing a ref value (the `current` property) during render can cause your component not to update as expected
src/components/studio/lineup-builder.tsx:206:19: warning react(set-state-in-effect): Calling setState synchronously within an effect can trigger cascading renders help: Effects should synchronize React with external systems. Calling setState synchronously inside an effect starts another render and is usually unnecessary. Derive the value during render, initialize state directly, or update it from the event that caused the change. Use an effect only when synchronizing with an external system.
src/components/studio/board-editor.tsx:288:6: warning react(exhaustive-effect-dependencies): Found missing effect dependencies help: Missing dependencies can cause an effect to fire less often than it should
src/components/studio/board-editor.tsx:292:6: warning react(exhaustive-effect-dependencies): Found missing effect dependencies help: Missing dependencies can cause an effect to fire less often than it should
src/components/studio/board-editor.tsx:296:6: warning react(exhaustive-effect-dependencies): Found missing effect dependencies help: Missing dependencies can cause an effect to fire less often than it should
src/components/studio/board-editor.tsx:329:5: warning react(preserve-manual-memoization): Existing memoization could not be preserved help: React Compiler has skipped optimizing this component because the existing manual memoization could not be preserved. The inferred dependencies did not match the manually specified dependencies, which could cause the value to change more or less frequently than expected. The inferred dependency was `setHistory`, but the source dependencies were [readOnly]. Inferred different dependency than source
src/components/studio/board-editor.tsx:367:5: warning react(preserve-manual-memoization): Existing memoization could not be preserved help: React Compiler has skipped optimizing this component because the existing manual memoization could not be preserved. The inferred dependencies did not match the manually specified dependencies, which could cause the value to change more or less frequently than expected. The inferred dependency was `setHistory`, but the source dependencies were [active, readOnly]. Inferred different dependency than source
src/components/studio/board-editor.tsx:286:47: warning react-hooks(exhaustive-deps): React Hook useEffect has missing dependencies: 'analyticsBase', and 'trackEvent' help: Either include it or remove the dependency array.
src/components/studio/board-editor.tsx:291:64: warning react-hooks(exhaustive-deps): React Hook useEffect has missing dependencies: 'analyticsBase', and 'trackEvent' help: Either include it or remove the dependency array.
src/components/studio/board-editor.tsx:295:17: warning react-hooks(exhaustive-deps): React Hook useEffect has a missing dependency: 'live' help: Either include it or remove the dependency array.
scripts/production-check.mjs:13:22: warning import(no-duplicates): Module 'path' is imported more than once in this file help: Merge these imports into a single import statement
src/routes/structure.tsx:236:25: warning react(no-unstable-nested-components): Do not define components during render. help: Move this component definition out of the parent component `BranchDetail` and pass data as props. If you want to allow component creation in props, set `allowAsProps` option to true.
src/routes/structure.tsx:241:25: warning react(no-unstable-nested-components): Do not define components during render. help: Move this component definition out of the parent component `BranchDetail` and pass data as props. If you want to allow component creation in props, set `allowAsProps` option to true.
src/routes/structure.tsx:256:25: warning react(no-unstable-nested-components): Do not define components during render. help: Move this component definition out of the parent component `BranchDetail` and pass data as props. If you want to allow component creation in props, set `allowAsProps` option to true.
src/routes/structure.tsx:262:25: warning react(no-unstable-nested-components): Do not define components during render. help: Move this component definition out of the parent component `BranchDetail` and pass data as props. If you want to allow component creation in props, set `allowAsProps` option to true.
src/routes/structure.tsx:271:25: warning react(no-unstable-nested-components): Do not define components during render. help: Move this component definition out of the parent component `BranchDetail` and pass data as props. If you want to allow component creation in props, set `allowAsProps` option to true.
src/app/root.tsx:68:89: warning react(hooks): Hooks may not be referenced as normal values; they must be called help: Call the Hook directly instead of passing or storing it as a value
src/routes/athletes.tsx:32:48: warning react(refs): Cannot access refs during render help: React refs are values that are not needed for rendering. Refs should only be accessed outside of render, such as in event handlers or effects. Accessing a ref value (the `current` property) during render can cause your component not to update as expected
/Users/akouta/Projects/academorix/apps/console:
 ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL  @academorix/console@0.0.1 lint: `oxlint -c ../../.oxlintrc.json . && node scripts/check-pickers.mjs && node scripts/check-platform.mjs && node ../../ci/scripts/check-rtl.mjs src`
Exit status 1
(node:91746) [DEP0169] DeprecationWarning: `url.parse()` behavior is not standardized and prone to errors that have security implications. Use the WHATWG URL API instead. CVEs are not issued for `url.parse()` vulnerabilities.
(Use `node --trace-deprecation ...` to show where the warning was created)
```

## Standards (copy; do not shorten)

Follow `AGENTS.md` rules. Never run any git command that writes. Never read `.env*` or `.secrets*`. One pnpm command at a time.

## Verify (one at a time, all must exit 0)

- `pnpm --filter @academorix/console typecheck`
- `pnpm --filter @academorix/console lint`
- `pnpm --filter @academorix/console test`
- `pnpm --filter @academorix/e2e typecheck`

## Report

What failed and why, what you changed (file:line), the tail of each verify command.
