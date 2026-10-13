# structure — organizations, branches, seasons

Organization hierarchy and season management. A team IS a scope node (tenancy owns
the tree); structure keeps the profile, seasons, registration windows and age rules.

## Run

```bash
pnpm --filter @academorix/backend dev
pnpm --filter @academorix/backend test  # includes structure.*
```

## Tables (tenant-owned, RLS ENABLE + FORCE)

| Table | PII | Notes |
| ----- | --- | ----- |
| `structure_regions` | no | tax/currency zones |
| `structure_organizations` | no | multi-academy groups |
| `structure_branches` | no | locations |
| `structure_seasons` | no | containers for teams |
| `structure_registration_windows` | no | enrollment periods |
| `structure_age_rules` | no | eligibility cut-offs |
| `structure_team_profiles` | no | local read model |

## Events

- `structure-changed` (organization/branch/team created/moved)
- `season-changed` (season created/status changed)
- `window-changed` (registration window open/changed/closed)
- `age-rule-changed` (age rule created/updated)

## Endpoints

- `adminStructure` — list organizations and regions
- `adminSeasons` — list seasons
- `createSeason` — create a new season
- `updateSeasonStatus` — transition season status
- `upsertRegistrationWindow` — create/update registration window
- `upsertAgeRule` — create/update age rule
