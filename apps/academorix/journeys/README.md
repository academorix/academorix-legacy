# @academorix/journeys

Playwright end-to-end journeys for the console (`apps/academorix/console`), the landing (`apps/academorix/landing`), the academy sites,
the phone app's API contract and the API itself. The header of [`playwright.config.ts`](playwright.config.ts) says
what each project needs (which servers start, which must already be up, the seeded backend and the demo password).

| Folder | Journeys |
| --- | --- |
| `console/`, `console-mocked/`, `screens/` | the console in a built bundle, with mocked answers where a journey needs them, and the screens pass |
| `landing/`, `sites/`, `preview/` | the landing, the academy websites and the preview hosts |
| `journeys/`, `pilot/` | the apps against the real backend, and the pilot academy's journeys |
| `mobile-contract/` | the phone app's API contract |
| `api/` | the API scenarios per service, isolation and personas |
| `smoke/` | the staging and production smoke runs |
| `a11y/` | accessibility sweeps (axe) |
| `support/`, `config/`, `ci/` | helpers, extra Playwright configs and the CI shell scripts |

```bash
pnpm --filter @academorix/journeys e2e              # every project
pnpm --filter @academorix/journeys e2e:console      # the console, desktop and phone widths
pnpm --filter @academorix/journeys test:journeys    # the journeys against `encore run`
pnpm --filter @academorix/journeys api:e2e          # the API scenarios
pnpm --filter @academorix/journeys smoke:staging    # the smoke run against staging
pnpm --filter @academorix/journeys test:unit        # node --test on the support code
```

A spec sits in the folder of its journey, not in a `__tests__/` folder: this unit is the repo's tests. Journeys
sign in the seeded demo personas only. Rules and the PII table are in [`AGENTS.md`](AGENTS.md).
