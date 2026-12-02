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
| `permission_denied` | no `CronGatewayKey` in this environment (Encore Cloud), or the header is missing or wrong |
| `not_found` | the key is right but the name is no cron of the app |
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
