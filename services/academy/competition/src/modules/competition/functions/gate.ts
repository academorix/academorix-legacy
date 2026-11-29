import { config } from "~encore/clients";

import { makeModuleGate } from "../../../../../../lib/module-gate";

/**
 * Competition's module gate (ACA-2583): competitions, entries, results, ladders, the match-day log
 * and past-match imports refuse with `module_off` while `competition` is off for the academy. The
 * fixture list and one fixture stay open (the schedule's matches view, the coach dashboard and the
 * family's development card read them), as do the team website pages (the `teams` module).
 */
export const gate = makeModuleGate((kind, key, authData) =>
  kind === "module"
    ? config.moduleFlag({ key }, authData ? { authData } : undefined)
    : config.capabilityFlag({ key }),
);
