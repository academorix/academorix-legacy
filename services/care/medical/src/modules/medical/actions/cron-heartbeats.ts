/**
 * Better Stack heartbeat of the medical alert flag republish (ACA-2933, incident management day
 * 1): the cron `medical-alert-flag-republish` (hourly, jobs.ts) calls `republishAlertFlagsCron`,
 * which runs the republish and, when the run finished, pings once. If it stops or keeps failing,
 * the pings stop and Better Stack alerts. The URL is the Encore secret
 * `BetterStackHeartbeatMedicalFlags`, set by a human in production only (unset = no ping), read
 * through `readAppSecret`. No child, record or academy is sent or logged.
 */
import { api } from "encore.dev/api";
import { secret } from "encore.dev/config";
import { warn } from "encore.dev/log";

import { runThenBeat } from "../../../../../../platform/service-kit/heartbeat";
import { readAppSecret } from "../../../../../../platform/service-kit/secrets";
import { republishAlertFlags } from "./alert-flag.action";

const betterStackHeartbeatMedicalFlags = secret("BetterStackHeartbeatMedicalFlags");

/** Internal: the republish cron's endpoint, the republish then its heartbeat. */
export const republishAlertFlagsCron = api(
  { expose: false, method: "POST", path: "/internal/medical/alert-flags/republish/cron" },
  async (): Promise<{ tenants: number; athletes: number }> =>
    runThenBeat("medical-flags", readAppSecret(betterStackHeartbeatMedicalFlags), warn, () =>
      republishAlertFlags(),
    ),
);
