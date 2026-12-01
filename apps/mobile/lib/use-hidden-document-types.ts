import { useEffectiveSettings, useFlag } from "@academorix/api/react";
import { hiddenDocumentTypesFrom, type DocumentType } from "@academorix/domain";

/**
 * The document types the academy hides from its "add a document" lists (`documents.hiddenTypes`,
 * HARDCODED-SCAN-PLAN move 9). The person's Effective Set carries the academy's values down the chain, so this costs no extra
 * request. While it loads, or on failure, nothing is hidden.
 * With the flag `care.safeguardingTypeMinimum` on (ACA-2708), the medical form, the photo consent
 * and "Other document" are never hidden, whatever is stored; the server applies the same rule.
 */
export function useHiddenDocumentTypes(): readonly DocumentType[] {
  const set = useEffectiveSettings("user");
  const keepMinimum = useFlag("care.safeguardingTypeMinimum") === true;
  return hiddenDocumentTypesFrom(
    set.data?.entries.find((e) => e.key === "documents.hiddenTypes")?.value,
    keepMinimum,
  );
}
