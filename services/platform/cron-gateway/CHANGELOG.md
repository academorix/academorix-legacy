# cron-gateway

## Unreleased

- ACA-3137: the service. `POST /internal/cron/:name` runs a cron job by name for a self-hosted scheduler, guarded by
  `X-Academorix-Cron-Key` against the `CronGatewayKey` secret (constant-time, fails closed when unset); the allow-list
  is the generated dispatch table of all 168 crons (`pnpm academorix gen cron-dispatch`, `--check`). No cron endpoint
  changed.
- ACA-3137 (CTO ruling 2 Dec, option 1): the gateway dispatches only on a deployment marked `ACADEMORIX_SELFHOST=1`.
  Without the marker every call is `not_found` (`endpoint not found`, as for an unknown route) before any key is
  compared; audit outcome `no_selfhost_marker`. An unknown cron name now answers the same words.
