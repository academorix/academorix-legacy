# Console screen checklist (spec 051 plan §98–100)

Copy into every console PR body. Tick each item or write why it doesn't apply.

**Before building (§98)**

- [ ] Searched `components/platform`, `components/dashboard/{crud,drawer,layout}` and HeroUI / HeroUI Pro docs. Reused what exists.
- [ ] Any new primitive is in `components/platform/` and used by more than one screen, or the PR says why not.

**Architecture**

- [ ] Correct domain (nav group) and route; the `NavItem.kind` classification matches the page chrome
- [ ] Permission boundary uses `useCan` / server flags (`canManage` …), never a client recomputation

**UI**

- [ ] HeroUI / HeroUI Pro components; `PageShell` + the one `PageHeader`; `ResourceTable` for lists; shared drawers
- [ ] Theme tokens only (no hex, no arbitrary colours); status via `LifecycleChip` / `EligibilityChip` / `AttentionChip`
- [ ] Works in comfortable, compact and dense

**UX**

- [ ] Loading (skeleton), empty (`EmptyState`: what, why, action) and error (`ErrorState`) states
- [ ] Destructive actions confirm and sit apart from other actions
- [ ] Keyboard path; visible focus; `Kbd` for shortcuts
- [ ] Phone layout (sheet nav, card list, full-screen drawer); RTL; dark mode

**Data**

- [ ] Hooks from `@academorix/api/react` only; writes through `use*` mutations; no `fetch`
- [ ] Validation and server errors shown at field and form level; `notify.apiError` for failures
- [ ] Pagination, search and filter state survive reload where useful (URL or table memory)
- [ ] Every string in `packages/figentra/i18n/assets/lang/{en,ar,ru}.json`; money via `formatMoney`; `pnpm academorix check i18n` exits 0 (read the exit status, see `apps/academorix/help/src/internal/runbooks/ci.md` §3)
- [ ] Tests: e2e smoke for the route; unit tests for pure logic
