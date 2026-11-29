import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";

import { pingHeartbeat, type HeartbeatResult } from "#lib/heartbeat";
import { readAppSecret } from "#lib/secrets";
import { betterStackHeartbeatScheduler } from "../../../infra/secrets";

/** Internal: one heartbeat run (the cron's endpoint). Never throws. */
export const schedulerHeartbeat = api(
  { expose: false, method: "POST", path: "/internal/config/betterstack/ping" },
  async (): Promise<{ result: HeartbeatResult }> => ({
    result: await pingHeartbeat("scheduler", readAppSecret(betterStackHeartbeatScheduler), warn),
  }),
);
