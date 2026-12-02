// Academorix file contract:
// Purpose: `POST /internal/cron/:name` (ACA-3137): the one endpoint a self-hosted scheduler calls to run an Encore cron job by name, only on a deployment marked ACADEMORIX_SELFHOST=1 and guarded by the X-Academorix-Cron-Key header against the CronGatewayKey secret; it makes the same internal call Encore Cloud's cron trigger makes.
// Boundary: maps the gate's decision (functions/cron-gate.function.ts) onto Encore errors and the audit log line; the allow-list is the generated table; it calls the crons' endpoints only through `~encore/clients` and changes none of them.
// Runtime: node (Encore service platform/cron-gateway)
// Governing contract: services/platform/cron-gateway/AGENTS.md
import { api, APIError, type Header } from "encore.dev/api";
import { info } from "encore.dev/log";

import { readAppSecret } from "#lib/secrets";

import { cronGatewayKey } from "../../../infra/secrets";
import { readSelfHostMarker } from "../../../infra/selfhost";
import { isSelfHostMarker, runCronGate, type CronAuditLine } from "../functions/cron-gate.function";
import { CRON_DISPATCH } from "../generated/cron-dispatch.registry";

/** A gateway call: which cron to run, and the gateway key. */
interface RunCronRequest {
  /** The cron job's name, as its `new CronJob("<name>", …)` declares it (`ocr-sweep`). */
  name: string;
  /** The gateway key; equal to the CronGatewayKey secret of this environment. */
  key?: Header<"X-Academorix-Cron-Key">;
}

/** The answer when the cron ran: its name and how long its endpoint took. */
interface RunCronResponse {
  cron: string;
  ms: number;
}

/** The `not_found` message: the same words Encore's router answers for a path it does not know. */
const NOT_FOUND_MESSAGE = "endpoint not found";

/** The audit line of a call: one structured log line, the cron name and the outcome only. */
function auditLine(line: CronAuditLine): void {
  info("cron gateway call", { cron: line.cron, outcome: line.outcome });
}

/**
 * Runs one cron job by name for a scheduler outside Encore Cloud (self-hosted production has no
 * cron trigger). Public on purpose: the self-host image routes only exposed endpoints, and every
 * cron endpoint is private. Fail closed: without the ACADEMORIX_SELFHOST=1 marker (Encore Cloud) every
 * call is `not_found` like an unknown route, before the key is looked at; with no CronGatewayKey
 * configured, or a missing or wrong key, `permission_denied`; a name that is no cron of the app is
 * `not_found`; a cron that throws is `internal`. `sensitive`: the key header never reaches a trace.
 */
export const runCron = api(
  { expose: true, auth: false, method: "POST", path: "/internal/cron/:name", sensitive: true },
  async (req: RunCronRequest): Promise<RunCronResponse> => {
    const result = await runCronGate(
      { name: req.name, key: req.key },
      {
        selfHost: isSelfHostMarker(readSelfHostMarker()),
        configuredKey: readAppSecret(cronGatewayKey),
        table: CRON_DISPATCH,
        audit: auditLine,
      },
    );
    switch (result.outcome) {
      case "ran":
        return { cron: result.cron, ms: result.ms };
      case "failed":
        throw APIError.internal("the cron job failed");
      case "no_selfhost_marker":
      case "unknown":
        throw APIError.notFound(NOT_FOUND_MESSAGE);
      case "disabled":
      case "denied":
        throw APIError.permissionDenied("cron gateway key required");
    }
  },
);
