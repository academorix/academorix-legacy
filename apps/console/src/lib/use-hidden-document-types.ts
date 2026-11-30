import { useEffectiveSettings, useFlag } from "@academorix/api/react";
import { hiddenDocumentTypesFrom, type DocumentType } from "@academorix/domain";

/**
 * The document types the academy hides from its "add a document" lists (`documents.hiddenTypes`,
 * HARDCODED-SCAN-PLAN move 9). Read from the academy's Effective Set, the same cached query the settings pages use. While it
 * loads, or if it fails, nothing is hidden: every type is offered.
 * With the flag `care.safeguardingTypeMinimum` on (ACA-2708), the medical form, the photo consent
 * and "Other document" are never hidden, whatever is stored; the server applies the same rule.
 */
export function useHiddenDocumentTypes(): readonly DocumentType[] {
  const set = useEffectiveSettings("tenant");
  const keepMinimum = useFlag("care.safeguardingTypeMinimum") === true;
  return hiddenDocumentTypesFrom(
    set.data?.entries.find((e) => e.key === "documents.hiddenTypes")?.value,
    keepMinimum,
  );
}
