import { config } from "~encore/clients";

import { makeModuleGate } from "../../../../../../lib/module-gate";

/**
 * Development's module gate (ACA-2583): `goals` (goals and goal settings), `performance` (tests,
 * norms, test boards and an athlete's results), `pathways` (pathways and scouting) and `awards`
 * (award templates, awards and certificates) refuse with `module_off` while off for the academy.
 * The player card, assessments, the card-suggestion queue, gradings and coach notes are not one of
 * these modules and stay open.
 */
export const gate = makeModuleGate((kind, key, authData) =>
  kind === "module"
    ? config.moduleFlag({ key }, authData ? { authData } : undefined)
    : config.capabilityFlag({ key }),
);
