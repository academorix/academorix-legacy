import { appMeta } from "encore.dev";
import { warn } from "encore.dev/log";
import { settings } from "~encore/clients";

import { coded } from "#lib/errors";
import { legalGateReader } from "#lib/legal-gate";

/*
 * Legal v2.2 L03 (`legal.gates.under13Accounts`, `@academorix/domain` legal-gates.ts): new athlete
 * profiles for children under 13 — every way one is added (`placeChild`: the console, an approved
 * registration, a placed lead, an import) — are closed in production until legal clears the UAE
 * child digital safety decree-law. Existing profiles stay untouched. An own login under 13 is
 * refused whatever this says (G-1, platform/service-kit/own-login.ts). apps/academorix/help/src/internal/runbooks/legal-gates.md.
 */
export const legalGate = legalGateReader(
  async (keys) => (await settings.platformValues({ keys })).values,
  () => appMeta().environment.name,
  warn,
  (code, message) => coded.failedPrecondition(code, message),
);
