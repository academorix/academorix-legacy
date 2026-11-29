import { config } from "~encore/clients";

import { makeModuleGate } from "../../../../../../lib/module-gate";

/**
 * Marketing's module gate (ACA-2583): campaigns, automations, audiences, templates, reports,
 * settings, in-app messages, referrals, contact imports, short links and the staff consent ledger
 * refuse with `module_off` while `marketing` is off for the academy. A printed short link stops
 * resolving (410) and the website bar shows nothing, both from the academy's own answer.
 *
 * Open on purpose, whatever the module: a member's own consent (read and change it, so a
 * withdrawal always works), the public unsubscribe and double opt-in links (consent records the
 * person asked for), and the `site-*` files (the academy website, not this module).
 */
export const gate = makeModuleGate((kind, key, authData) =>
  kind === "module"
    ? config.moduleFlag({ key }, authData ? { authData } : undefined)
    : config.capabilityFlag({ key }),
);
