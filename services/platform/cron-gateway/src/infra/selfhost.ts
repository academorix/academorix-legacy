// Self-host marker of this service (ACA-3137, CTO ruling 2 Dec, FIG-88): the one environment read of the cron gateway.
// The self-host image sets ACADEMORIX_SELFHOST=1 (infra/selfhost compose / production stack); Encore Cloud never does, so
// there the gateway answers `not_found` for every call, even with a configured and matching CronGatewayKey.

/** The raw `ACADEMORIX_SELFHOST` value of this process, read per call; `isSelfHostMarker` decides what counts. */
export function readSelfHostMarker(): string | undefined {
  return process.env.ACADEMORIX_SELFHOST;
}
