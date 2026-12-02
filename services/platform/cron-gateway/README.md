# cron-gateway

One key-guarded endpoint that runs an Encore cron job by name, for self-hosted environments where Encore Cloud's cron
trigger does not run (ACA-3137). Agent rules: `AGENTS.md`.

## Calling it

```
POST /internal/cron/<cron-name>
X-Academorix-Cron-Key: <the CronGatewayKey value of this environment>
```

| Answer | When |
| --- | --- |
| `200 { cron, ms }` | the cron's endpoint ran |
| `not_found` (`endpoint not found`) | not a self-hosted deployment (no `ACADEMORIX_SELFHOST=1`, e.g. Encore Cloud), whatever the key: the same answer as an unknown route |
| `permission_denied` | self-hosted, but no `CronGatewayKey` in this environment, or the header is missing or wrong |
| `not_found` (`endpoint not found`) | the key is right but the name is no cron of the app |
| `internal` | the cron's endpoint threw (its own logs say why) |

The scheduler (CRONS-PROD.md: `supercronic` on the same host) turns each cron's schedule into a crontab line and calls
this endpoint on the private network. Crons stay idempotent; a run that outlives the scheduler's timeout may still finish.

## The dispatch table

`src/modules/cron_gateway/generated/cron-dispatch.registry.ts` maps every cron name to its endpoint's client call. It is
generated:

```bash
pnpm academorix gen cron-dispatch           # rewrite it after adding, renaming, moving or removing a CronJob
pnpm academorix gen cron-dispatch --check   # fail when it is stale (box gate line)
```

## Secret

`CronGatewayKey` (`src/infra/secrets.ts`), value set by a human in self-hosted environments only. Unset keeps the
gateway closed.

## Self-host marker

The gateway runs a cron only when the process has `ACADEMORIX_SELFHOST=1` (exactly `1`; the self-host image sets it).
Encore Cloud never sets it, so there the endpoint answers `not_found` for every call, even with a matching key.
