import { useReadiness } from "@academorix/api/react";
import { roleCan } from "@academorix/iam";

import { useConsoleSession } from "@/lib/console-session";

import { setupProgress, nextStep, showSetupMode } from "./setup-model";

/*
 * The one read behind set-up mode (strip, guide, Home, Requirements). The server decides `live`;
 * only people who manage the academy may read it, so for anyone else `active` stays false.
 */
export function useSetup() {
  const { me } = useConsoleSession();
  const manage = roleCan(me?.consoleRole ?? null, "settings.tenant.edit");
  const readiness = useReadiness(Boolean(me) && manage);
  const data = readiness.data;
  const steps = data?.steps ?? [];
  return {
    readiness,
    data,
    steps,
    manage,
    active: showSetupMode(data?.live, Boolean(data)),
    progress: setupProgress(steps),
    next: nextStep(steps),
  };
}
