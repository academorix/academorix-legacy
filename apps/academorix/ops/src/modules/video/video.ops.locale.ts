/**
 * The ops video words' locale namespace (ADR 0084 sections 2 and 10.1, ACA-3070, ACA-3996).
 *
 * Starts with the video runs' worker lines (ACA-3996, CTO ruling 3 Dec 2026): a run queued with no
 * video worker target reads "Milan, waiting for capacity", and the runs page says where video work
 * runs now; and `ops.video.runs.kind.blur`, moved out of the flat catalogue when it stopped naming a
 * place ("Face blur"). In `apps/academorix/ops/assets/lang/<locale>/video.ops.json`, nested by path. The other
 * `ops.video.*` keys stay in the flat catalogue until the ops wave moves them here. Code still reads
 * the moved keys by their old names: the ops console's catalogue loader
 * (`src/components/i18n/namespaces.ts`) and the i18n check put them back under `movedFrom`.
 */
import { defineLocaleNamespace } from "@academorix/api";

/** The `video.ops` namespace: ops video words, loaded by the ops console only. */
export const videoOpsLocale = defineLocaleNamespace({
  id: "video.ops",
  surfaces: ["ops"],
  visibility: "module",
  legal: [],
  movedFrom: "ops.video",
});
