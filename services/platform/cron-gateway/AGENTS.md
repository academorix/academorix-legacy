# cron-gateway — agent guide

Runs an Encore cron job by name for a scheduler outside Encore Cloud (ACA-3137, CTO ruling 2 Dec, FIG-88). The
design is `infra/selfhost/CRONS-PROD.md` (ACA-3137 part B): the self-host image runs the services but triggers no
cron, and all cron endpoints are private (`expose: false`), so an in-VPC scheduler cannot call them. It calls this
service's one endpoint instead, and the gateway makes the same internal call Encore Cloud's cron trigger makes.

- **One endpoint:** `POST /internal/cron/:name` (`runCron`, `expose: true`, `auth: false`, `sensitive: true`),
  header `X-Academorix-Cron-Key`. No middlewares, no database, no session.
- **Fail closed.** The key is the Encore secret `CronGatewayKey`, read only through `readAppSecret()`
  (`#lib/secrets`). Unset or the reserved `unset` (Encore Cloud, and always under `encore test`): every call is
  `permission_denied` and nothing runs. The owner sets a value only in self-hosted environments.
- **Order of checks** (`functions/cron-gate.function.ts`): configured key, then the caller's key (SHA-256 of both,
  `timingSafeEqual` on two 32-byte digests: no early return on a length), then the name (an own key of the table,
  else `not_found`), then the call. Nothing is dispatched before the last step; a caller without the key learns
  nothing about which crons exist.
- **The allow-list is generated:** `src/modules/cron_gateway/generated/cron-dispatch.registry.ts`, written by
  `pnpm academorix gen cron-dispatch` from every `new CronJob(` under `services/`. Never edit it by hand.
  `pnpm academorix gen cron-dispatch --check` fails when a cron is added, renamed, moved or removed and the table
  was not regenerated; `pnpm academorix merge regen` runs it. A cron missing from the table never runs on self-host.
- **No cron endpoint is changed** for the gateway: it calls each through `~encore/clients` with no request, exactly as
  the cron trigger does, so their own middlewares and feature flags behave as on Encore Cloud. Keep this service free
  of logic: it depends on every service that declares a cron.
- **Audit:** one structured log line per call, `cron gateway call` with `{ cron, outcome }` only (`ran`, `failed`,
  `disabled`, `denied`, `unknown`). The cron is `(unchecked)` until the name is known to be a cron. Never the key,
  the request, a cron's answer or its error text.
- **Never public on self-host:** the scheduler calls the app on the private Docker network; the tunnel ingress refuses
  `^/internal/cron/` (config, CTO); the key is the third layer. On Encore Cloud the path is public and covered by the
  unset key alone.
- **Tests:** `src/modules/cron_gateway/functions/__tests__/cron-gate.function.test.ts` (pure, no Encore runtime);
  the generator's tests are `packages/academorix/cli/__tests__/gen/cron-dispatch.test.mjs`.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| none | — | the gateway stores nothing; its log line is a cron name and an outcome |
