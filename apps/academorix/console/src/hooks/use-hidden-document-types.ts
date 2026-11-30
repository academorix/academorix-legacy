import { useEffectiveSettings } from "@academorix/api/react";
import { hiddenDocumentTypesFrom, type DocumentType } from "@academorix/domain";

/**
 * The document types the academy hides from its "add a document" lists (`documents.hiddenTypes`,
 * HARDCODED-SCAN-PLAN move 9). Read from the academy's Effective Set, the same cached query the
 * settings pages use. While it loads, or if it fails, nothing is hidden: every type is offered.
 */
export function useHiddenDocumentTypes(): readonly DocumentType[] {
  const set = useEffectiveSettings("tenant");
  return hiddenDocumentTypesFrom(
    set.data?.entries.find((e) => e.key === "documents.hiddenTypes")?.value,
  );
}
