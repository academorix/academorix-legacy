# apps/academorix/journeys — agent guide

The Playwright end-to-end journeys for the console, the landing, the academy sites, the phone app's API contract
and the API itself (`api/`, `console/`, `journeys/`, `landing/`, `mobile-contract/`, `preview/`, `smoke/`, `a11y/`
and the others). Read `README.md` and the header of `playwright.config.ts` first; the root `AGENTS.md` holds.

## Rules

1. **A spec sits in the folder of its journey** (`console/`, `api/`, `smoke/` …), not in a `__tests__/` folder:
   this unit is the repo's tests, and the layout check treats it so (`apps/academorix/help/src/internal/standards/repo-layout.md`, section 7).
   Shared helpers live in `support/` (and `api/support/`), never in a `lib/`, `utils/` or `helpers/` folder.
2. **Seed accounts only.** The journeys sign in the seeded demo personas; they never use a real account, and
   the demo password comes from `ACADEMORIX_DEMO_PASSWORD` in the shell, never from a file.
3. **No fixtures.** The console journeys run against the real local API (`encore run`, seeded); a test that
   needs a backend says so in its project, and CI rows without one skip it with a reason.
4. **Tenant and scope are never request parameters**; the API journeys check the isolation rules instead of
   passing a tenant (`src/__tests__/api/isolation.test.ts`).
5. **Plain-Node unit tests** (`*.unit.mjs`, `pnpm --filter @academorix/journeys test:unit`) cover the support code.
6. **Secrets:** none here. Staging and production URLs are public; a token comes from the environment.
7. **Reports and auth state** (`playwright-report/`, `test-results/`, `.auth/`) are gitignored and never committed.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Seeded demo personas (fake names, emails, children) | the local or staging database, created by `/dev/seed` | fake only; the browser auth state in `.auth/` is gitignored |
| Screenshots, traces and reports | `test-results/`, `playwright-report/` (gitignored) | taken on demo data only; never attach one made on a real account |
