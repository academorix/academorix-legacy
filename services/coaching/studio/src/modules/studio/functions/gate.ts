import { config } from "~encore/clients";

import { makeModuleGate } from "../../../../../../lib/module-gate";

/**
 * Coach Studio's module gate (ACA-2583): boards, drills, formations, lineups, plans, props,
 * curricula, the event map, a session's Studio items, the AI proposals and drafts and a player's
 * roles refuse with `module_off` while `studio` is off for the academy. Two reads stay open for the
 * screens of other modules: a team's lineups list (the schedule's matches view) and an athlete's
 * event map (the athlete profile).
 */
export const gate = makeModuleGate((kind, key, authData) =>
  kind === "module"
    ? config.moduleFlag({ key }, authData ? { authData } : undefined)
    : config.capabilityFlag({ key }),
);
