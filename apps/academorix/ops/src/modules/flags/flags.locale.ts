/**
 * The ops flags words' locale namespace (ADR 0084 sections 2 and 10.1, ACA-3070, ACA-2554).
 *
 * Starts with `ops.flags.athleteDataNeverFollows` (the line under the per-capability provider override on
 * Ops, Flags: athlete data never follows an override to the Claude API; CTO, 2 Dec 2026), in
 * `apps/academorix/ops/assets/lang/<locale>/flags.json`, nested by path. The other `ops.flags.*` keys stay
 * in the flat catalogue until the ops wave moves them here. Code still reads the moved key by its old name:
 * the ops console's catalogue loader (`src/components/i18n/namespaces.ts`) and the i18n check put it back
 * under `movedFrom`.
 */
import { defineLocaleNamespace } from "@academorix/api";

/** The `flags` namespace: ops flags words, loaded by the ops console only. */
export const flagsLocale = defineLocaleNamespace({
  id: "flags",
  surfaces: ["ops"],
  visibility: "module",
  legal: [],
  movedFrom: "ops.flags",
});
