import { config } from "~encore/clients";

import { makeModuleGate } from "../../../../../../platform/service-kit/module-gate";

/**
 * The assistant's module gate (ACA-2890): a capability that exists only while an academy module is
 * on (capabilities.ts CAPABILITY_MODULE: `athlete.wearables` behind `wearables`) is answered here,
 * by the shared gate (makeModuleGate, ../../lib/module-gate.ts), never by a private read. run.ts
 * refuses such a capability as unknown, before any record is read, while the gate answers it off.
 *
 * The answer follows the shared rules (moduleVerdict, ../../lib/flag-answer.ts): a stored OFF
 * refuses; a global kill switch refuses over an academy's ON; while config can't be read, a kill
 * switch last known engaged or not known refuses, else the academy's last-known answer, else the
 * row's `whenUnknown`, else the catalogue default. Answers are kept 30 seconds per academy, member
 * and key.
 *
 * The assistant owns no module of its own, so this gate refuses no endpoint with `module_off`:
 * it only tells run.ts whether a module-bound capability exists for the caller.
 */
export const gate = makeModuleGate((kind, key, authData) =>
  kind === "module"
    ? config.moduleFlag({ key }, authData ? { authData } : undefined)
    : config.capabilityFlag({ key }),
);

/** Tests: drop the cached and the last-known answers (an operator override changes them). */
export const resetGateCache = () => gate.reset();
