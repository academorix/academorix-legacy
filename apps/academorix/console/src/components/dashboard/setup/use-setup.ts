import { useReadiness } from "@academorix/api/react";
import { roleCan } from "@academorix/iam";

import { useConsoleSession } from "@/components/console-session/console-session";

import { setupProgress, nextStep, showSetupMode } from "./setup-model";

/*
 * The one read behind set-up mode (strip, guide, Home, Requirements). The server decides `live`;
 * only people who manage the academy may read it, so for anyone else `active` stays false.
 */
export function useSetup() {
  const { me } = useConsoleSession();
  const manage = roleCan(me?.consoleRole ?? null, "settings.tenant.edit");
  const enabled = Boolean(me) && manage;
  const readiness = useReadiness(enabled);
  const data = readiness.data;
  const steps = data?.steps ?? [];
  return {
    readiness,
    data,
    steps,
    manage,
    /** The read has answered (a failure too), or is not made for this person: `active` is final. */
    settled: !enabled || readiness.status !== "pending",
    active: showSetupMode(data?.live, Boolean(data)),
    progress: setupProgress(steps),
    next: nextStep(steps),
  };
}
