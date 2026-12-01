# Staff mode PR checklist (spec 054)

Copy into every spec 054 PR body. Tick each item or write why it doesn't apply.

**Scope**

- [ ] The task passes the scope rule (`apps/academorix/help/src/internal/specs/054-mobile-staff-mode/design.md` § Scope rule): done away from a desk, one record, one decision, an endpoint with a server flag
- [ ] Anything the screen doesn't handle has "Open in console" via `consoleLink(target)`, and the target is in `CONSOLE_PATHS` (`check-console-paths` green)
- [ ] No coach, family or athlete screen changed, unless the task says so (15.2)

**Permissions and tenancy**

- [ ] Tabs come from `staffTabs(...)`; entry points use `useCan`; **actions** render from the server flag on the record (`canCheckIn`, `can.decide`, `canApprove` / blocker, `canManageClearances`)
- [ ] Tenant and scope come from the session; no tenant, scope or person id is read from user input; the workspace hint is only a hint
- [ ] New endpoints: `auth: true`, typed, `Idempotency-Key` on writes, `notFound` for cross-tenant, cursor lists, isolation test

**Data**

- [ ] Hooks from `@academorix/api/react` only; writes through `use*` mutations; no `fetch`
- [ ] Money in minor units with `formatMoney`; payments are never queued offline
- [ ] Only desk check-in uses the offline queue; the queue payload holds ids, stage and time only
- [ ] Special-category reads use `gcTime: 0`, aren't persisted, sit behind the privacy cover, and medical reads are audited
- [ ] No child name, medical detail or person-linked amount in a push title or body, an analytics event or a URL
- [ ] Sign-out clears what this PR stores on the device (`session-reset.ts`)

**UI**

- [ ] HeroUI Native + Uniwind tokens; light and dark; `en`, `ar` (RTL) and `ru` strings in `packages/figentra/i18n/assets/lang`
- [ ] iPhone and iPad (portrait, landscape, Split View ⅓) from the width class, never the device type
- [ ] Accessible label on every pressable; state shown with icon + word, never colour alone (pickup "Don't release")
- [ ] Haptic on confirmations; native stack headers; `formSheet` for flows; pull-to-refresh on lists
- [ ] Loading, empty (says what and why), error, offline and module-off states

**Verify**

- [ ] `pnpm --filter @academorix/mobile typecheck` · `lint` · `test`
- [ ] `encore test` for every service touched
- [ ] The Maestro journey named in the task (S1–S8) on iPhone 17 Pro + iPad Pro 13"
- [ ] The matching `cbc6fc6270:docs/history/REMAINING-TASKS.md` row is updated, or deleted when the work ships
