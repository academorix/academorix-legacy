/**
 * The ops support sessions words' locale namespace (ADR 0084 sections 2 and 10.1, ACA-3070; ACA-2638,
 * ported by ACA-3951).
 *
 * The Support page's sessions words (board OpsSupport: the sessions list, "What the academy sees", Start a
 * session, Export the log), in `apps/academorix/ops/assets/lang/<locale>/sessions.json`, nested by path. New
 * words go here, never into the frozen flat catalogue. Code reads them by their dotted keys under
 * `movedFrom`: the ops console's catalogue loader (`src/components/i18n/namespaces.ts`) and the i18n check
 * put them back there.
 */
import { defineLocaleNamespace } from "@academorix/api";

/** The `sessions` namespace: ops support sessions words, loaded by the ops console only. */
export const sessionsLocale = defineLocaleNamespace({
  id: "sessions",
  surfaces: ["ops"],
  visibility: "module",
  legal: [],
  movedFrom: "ops.sessions",
});
