import { defineService } from "../../service-kit/kit/declaration";

/*
 * The declaration of the cron-gateway service: what packages/academorix/cli/src/core/scripts/gen/gen-service.script.mjs reads (it never runs this
 * file) to write encore.service.ts. Literals only. This file is the source of truth: edit it, then run
 * `pnpm academorix gen service`; 0 of 1 endpoints are generated, 1 stays by hand.
 *
 * The endpoints in handWritten stay where they are, with the reason each could not be generated.
 */
export const declaration = defineService({
  name: "cron-gateway",
  summary: `cron-gateway — runs an Encore cron job by name for a scheduler outside Encore Cloud (ACA-3137).
Self-hosted production runs the services but no cron trigger, and every cron endpoint is private, so
its scheduler calls one key-guarded endpoint, \`POST /internal/cron/:name\`, which makes the same
internal call Encore Cloud's trigger makes. The allow-list is the generated dispatch table.

No middlewares, no database: the caller is a machine with the CronGatewayKey, never a session, and
the crons' own services see exactly the call Encore Cloud makes. Fails closed where the key is unset.`,
  middlewares: [],
  handWritten: {
    endpoints: [
      // exposed with no session (auth: false): a machine endpoint guarded by the X-Academorix-Cron-Key header; the generator writes session-authenticated endpoints only
      { export: "runCron", file: "./modules/cron_gateway/actions/run-cron.action" },
    ],
  },
});
