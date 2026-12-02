# cron-gateway

## Unreleased

- ACA-3137: the service. `POST /internal/cron/:name` runs a cron job by name for a self-hosted scheduler, guarded by
  `X-Academorix-Cron-Key` against the `CronGatewayKey` secret (constant-time, fails closed when unset); the allow-list
  is the generated dispatch table of all 168 crons (`pnpm academorix gen cron-dispatch`, `--check`). No cron endpoint
  changed.
