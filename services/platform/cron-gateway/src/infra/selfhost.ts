// Self-host marker of this service (ACA-3137, CTO ruling 2 Dec, FIG-88): the one environment read of the cron gateway.
// The self-host image sets ACADEMORIX_SELFHOST=1 (infra/selfhost compose / production stack); Encore Cloud never does, so
// there the gateway answers `not_found` for every call, even with a configured and matching CronGatewayKey.

import { isSelfhostMarker, SELFHOST_MARKER_NAME } from "@academorix/domain";

/**
 * Whether this process carries the self-host marker, read per call: exactly `ACADEMORIX_SELFHOST=1`,
 * decided by the region model's one marker helper (`isSelfhostMarker`, ACA-3982 r2). The boot check
 * (`assertSelfhostBoot` in encore.service.ts) already refused a marked process under any name but
 * production-selfhost / staging-selfhost.
 */
export function readSelfHostMarker(): boolean {
  return isSelfhostMarker(process.env[SELFHOST_MARKER_NAME]);
}
