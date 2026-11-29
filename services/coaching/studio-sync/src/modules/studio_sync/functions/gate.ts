import { config } from "~encore/clients";

import { makeModuleGate } from "../../../../../../lib/module-gate";

/**
 * Live Boards' module gate (ACA-2583): a board's live session is part of Coach Studio, so the
 * `/studio/sync/:boardId` handshake refuses with `module_off` while `studio` is off for the academy.
 */
export const gate = makeModuleGate((kind, key, authData) =>
  kind === "module"
    ? config.moduleFlag({ key }, authData ? { authData } : undefined)
    : config.capabilityFlag({ key }),
);
