/**
 * Better Stack heartbeat of the account erase cron (ACA-2933, incident management day 1): the
 * cron `identity-erase-deleted-accounts` (hourly, jobs.ts) calls `eraseDeletedAccountsCron`, which
 * runs the erase job and, when the run finished, pings once. If the erase stops or keeps failing,
 * the pings stop and Better Stack alerts, well inside the 30-day erase promise. The URL is the
 * Encore secret `BetterStackHeartbeatAccountErase`, set by a human in production only (unset = no
 * ping), read through `readAppSecret`. No account, address or count is sent; the existing log
 * alerts (`identity.account_erase_failed`) still name a failed erase.
 */
import { api } from "encore.dev/api";
import { secret } from "encore.dev/config";
import { warn } from "encore.dev/log";

import { runThenBeat } from "../../../../../../platform/service-kit/heartbeat";
import { readAppSecret } from "../../../../../../platform/service-kit/secrets";
import { eraseDeletedAccounts } from "../../account/actions/account-erase-job.action";

const betterStackHeartbeatAccountErase = secret("BetterStackHeartbeatAccountErase");

/** Internal: the erase cron's endpoint, the erase job then its heartbeat. */
export const eraseDeletedAccountsCron = api(
  { expose: false, method: "POST", path: "/internal/identity/erase-deleted-accounts/cron" },
  async (): Promise<{ erased: number }> =>
    runThenBeat("account-erase", readAppSecret(betterStackHeartbeatAccountErase), warn, () =>
      eraseDeletedAccounts(),
    ),
);
