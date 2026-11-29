import { appMeta } from "encore.dev";
import { warn } from "encore.dev/log";
import { settings } from "~encore/clients";

import { coded } from "../../../../../../lib/errors";
import { legalGateReader } from "../../../../../../lib/legal-gate";

/*
 * Legal v2.2 T02 / L04 (`legal.gates.clinicalNotes`, `@academorix/domain` legal-gates.ts): restricted
 * clinical processing — clinical notes and the clinical injury entries (diagnosis, treatment, scans)
 * — is closed in production until legal clears it. While closed, api.ts writes none and reads none
 * back (the profile answers without them and `access.clinical` false); the stored rows stay
 * untouched, and erasure still removes them. docs/runbooks/legal-gates.md has the assessment.
 */
export const legalGate = legalGateReader(
  async (keys) => (await settings.platformValues({ keys })).values,
  () => appMeta().environment.name,
  warn,
  (code, message) => coded.failedPrecondition(code, message),
);
