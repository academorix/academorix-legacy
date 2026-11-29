import { config } from "~encore/clients";

import { makeModuleGate } from "../../../../../../lib/module-gate";

/**
 * People's module gate (ACA-2583): the `trials` module (trial slots and candidates), the
 * `enrollment` module (leads, registrations, waitlists and offers) and, by document type, the
 * `identityDocuments` module (documents.ts) refuse with `module_off` while off for the academy.
 * The public registration form reads the academy's own answer.
 */
export const gate = makeModuleGate((kind, key, authData) =>
  kind === "module"
    ? config.moduleFlag({ key }, authData ? { authData } : undefined)
    : config.capabilityFlag({ key }),
);
