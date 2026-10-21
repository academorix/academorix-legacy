# structure — organizations, branches, regions

Organization hierarchy read model. A team IS a scope node (tenancy owns the tree); structure
keeps a profile mirror. **Seasons, registration windows, age rules and the rollover are owned by
tenancy** (`services/platform/tenancy`: `console.ts`, `seasons-rules.ts`) — one `structure_seasons`,
the one the console, `tenantContext` and `season-changed` use (row 2.40; migration
`2_drop_seasons` removed this service's unused copies).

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
| `structure_team_profiles` | no | local read model; `season_id` is tenancy's season |
| `structure_custom_attributes` | no | academy-defined enrollment fields (row 2.52b); values live in people's enrollment `attributes`; archived, never deleted |

## Events

- `structure-changed` (organization/branch/team created/moved)

## Endpoints

- `adminStructure` — list organizations and regions
- `listCustomAttributes` / `createCustomAttribute` / `updateCustomAttribute` / `archiveCustomAttribute` —
  custom fields (`/structure/custom-attributes`); reads: any member, writes: `structure.edit`, idempotent + audited
- private demo-world writers / purge / coverage (`demo-data.ts`, `demo-purge.ts`)
