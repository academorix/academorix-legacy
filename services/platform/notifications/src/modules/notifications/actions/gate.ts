import { config } from "~encore/clients";

import { makeModuleGate } from "../../../../../service-kit/module-gate";

/**
 * Notifications's module gate (ACA-2630, CTO ruling D2 (a)): the announcements, delivery log and
 * notification settings endpoints refuse with `module_off` while the module is off for the academy
 * (packages/academorix/api/src/core/flags.gates.ts names each endpoint's module). Each of them is a
 * `core` module: the gate never refuses it and does not ask config.
 *
 * The notification categories' modules (NOTIFICATION_CATEGORY_MODULES: the community) are answered
 * by the same gate (api.ts `categoryModulesOn`, ACA-2890): a category is listed only while its
 * module is on for the caller. That answer follows the shared rules (moduleVerdict,
 * ../../lib/flag-answer.ts): a stored OFF or a global kill switch hides it, and while config can't
 * be read a kill switch last known engaged or not known hides it, else the academy's last-known
 * answer, else the row's `whenUnknown` (closed for the community).
 */
export const gate = makeModuleGate((kind, key, authData) =>
  kind === "module"
    ? config.moduleFlag({ key }, authData ? { authData } : undefined)
    : config.capabilityFlag({ key }),
);
